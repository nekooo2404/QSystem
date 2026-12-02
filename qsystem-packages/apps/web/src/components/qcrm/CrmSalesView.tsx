'use client';

import * as React from 'react';
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  FileCheck2,
  FileText,
  PackageMinus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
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
  radiusVars,
  spacingVars,
  textSizeVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import type { SalesInvoiceStatus, SalesOrderStatus, SalesQuoteStatus } from '@qsystem/contracts';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../ui';
import { ApiError } from '../../lib/api/client';
import { useSession } from '../../lib/auth/session-context';
import { humanizeApiError } from '../../lib/errors/humanize';
import {
  convertSalesQuoteToOrder,
  createSalesInvoiceFromOrder,
  createSalesQuote,
  formatCrmVnd,
  INVOICE_STATUS_LABELS,
  listSalesInvoices,
  listSalesOrders,
  listSalesQuotes,
  ORDER_STATUS_LABELS,
  QUOTE_STATUS_LABELS,
  recordSalesInvoicePayment,
  type SalesInvoiceDto,
  type SalesOrderDto,
  type SalesQuoteDto,
} from '../../features/crm/api/crm-sales-marketing.api';
import {
  issueStockForSalesOrder,
  listProducts as listSupplyProducts,
  listWarehouses as listSupplyWarehouses,
  type ProductCatalogDto,
  type WarehouseDto,
} from '../../features/supply';
import type { CustomerRow, OpportunityRow } from './crm.storage';

type SalesTabId = 'quotes' | 'orders' | 'invoices';
type SelectorOptionItem = SelectorProps['options'][number];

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
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    paddingTop: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-5'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  toolbarRight: {
    display: 'flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-2'],
    paddingBottom: spacingVars['--spacing-2'],
  },
  searchWrap: {
    width: '220px',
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
  lineItemRow: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 0.7fr) minmax(0, 1fr) auto',
    gap: spacingVars['--spacing-2'],
    alignItems: 'end',
    paddingBlock: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-3'],
    borderRadius: radiusVars['--radius-element'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
    backgroundColor: colorVars['--color-background-muted'],
  },
  summaryBox: {
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-3'],
    borderRadius: radiusVars['--radius-element'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
    backgroundColor: colorVars['--color-background-muted'],
  },
});

function quoteBadgeVariant(status: SalesQuoteStatus): BadgeVariant {
  if (status === 'ACCEPTED') return 'success';
  if (status === 'REJECTED' || status === 'EXPIRED') return 'error';
  if (status === 'SENT') return 'info';
  return 'neutral';
}

function orderBadgeVariant(status: SalesOrderStatus): BadgeVariant {
  if (status === 'DELIVERED') return 'success';
  if (status === 'CONFIRMED' || status === 'FULFILLING') return 'info';
  if (status === 'CANCELLED') return 'error';
  return 'neutral';
}

function invoiceBadgeVariant(status: SalesInvoiceStatus): BadgeVariant {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIAL') return 'warning';
  if (status === 'OVERDUE' || status === 'CANCELLED') return 'error';
  return 'neutral';
}

function formatDateVi(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

function errMsg(err: unknown): string {
  if (err instanceof ApiError) return err.message || humanizeApiError(err.code, err.status);
  return 'Không thể xử lý yêu cầu bán hàng. Vui lòng thử lại.';
}

interface CrmSalesViewProps {
  customers: CustomerRow[];
  opportunities: OpportunityRow[];
}

interface LineDraft {
  key: string;
  name: string;
  quantity: string;
  unitPriceVnd: string;
}

export function CrmSalesView({ customers, opportunities }: CrmSalesViewProps) {
  const { me } = useSession();
  const canWriteSales = me?.role === 'DIRECTOR' || me?.role === 'MANAGER';
  const canRecordPayment = me?.role === 'DIRECTOR' || me?.role === 'MANAGER' || me?.role === 'ACCOUNTANT';
  const canIssueStock = me?.role === 'DIRECTOR' || me?.role === 'MANAGER' || me?.role === 'WAREHOUSE';

  const [tab, setTab] = React.useState<SalesTabId>('quotes');
  const [search, setSearch] = React.useState('');
  const [quotes, setQuotes] = React.useState<SalesQuoteDto[]>([]);
  const [orders, setOrders] = React.useState<SalesOrderDto[]>([]);
  const [invoices, setInvoices] = React.useState<SalesInvoiceDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Create Quote modal
  const [quoteOpen, setQuoteOpen] = React.useState(false);
  const [customerId, setCustomerId] = React.useState('');
  const [dealId, setDealId] = React.useState('__none__');
  const [title, setTitle] = React.useState('');
  const [taxRate, setTaxRate] = React.useState('10');
  const [notes, setNotes] = React.useState('');
  const [lines, setLines] = React.useState<LineDraft[]>([
    { key: 'l1', name: 'Gói triển khai QSystem Enterprise', quantity: '1', unitPriceVnd: '25000000' },
  ]);
  const [savingQuote, setSavingQuote] = React.useState(false);

  // Record Payment modal
  const [payInvoice, setPayInvoice] = React.useState<SalesInvoiceDto | null>(null);
  const [payAmount, setPayAmount] = React.useState('');
  const [payNote, setPayNote] = React.useState('');
  const [savingPay, setSavingPay] = React.useState(false);

  // 1-click Stock Issue modal (QCRM Order -> QSupply Stock Issue)
  const [issueOrder, setIssueOrder] = React.useState<SalesOrderDto | null>(null);
  const [warehouses, setWarehouses] = React.useState<WarehouseDto[]>([]);
  const [supplyProducts, setSupplyProducts] = React.useState<ProductCatalogDto[]>([]);
  const [issueWarehouseId, setIssueWarehouseId] = React.useState('');
  const [issueProductId, setIssueProductId] = React.useState('');
  const [issueQty, setIssueQty] = React.useState('1');
  const [issueNote, setIssueNote] = React.useState('');
  const [loadingSupplyCatalog, setLoadingSupplyCatalog] = React.useState(false);
  const [savingIssue, setSavingIssue] = React.useState(false);

  const panelId = React.useId();

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [qRes, oRes, iRes] = await Promise.all([
        listSalesQuotes(),
        listSalesOrders(),
        listSalesInvoices(),
      ]);
      setQuotes(qRes.items);
      setOrders(oRes.items);
      setInvoices(iRes.items);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const customerOptions = React.useMemo<SelectorOptionItem[]>(
    () => customers.map((c) => ({ value: c.id, label: c.name })),
    [customers],
  );

  const dealOptions = React.useMemo<SelectorOptionItem[]>(
    () => [
      { value: '__none__', label: 'Không gắn cơ hội' },
      ...opportunities
        .filter((o) => !customerId || o.customerId === customerId)
        .map((o) => ({ value: o.id, label: o.name })),
    ],
    [opportunities, customerId],
  );

  const quotePreviewTotal = React.useMemo(() => {
    const sub = lines.reduce((sum, l) => {
      const qty = Number(l.quantity) || 0;
      const price = Number(l.unitPriceVnd.replace(/[^\d]/g, '')) || 0;
      return sum + Math.max(0, Math.round(qty * price));
    }, 0);
    const vat = Math.round((sub * (Number(taxRate) || 0)) / 100);
    return { sub, vat, total: sub + vat };
  }, [lines, taxRate]);

  async function handleCreateQuote(e: React.FormEvent) {
    e.preventDefault();
    const targetCustomer = customerId || customers[0]?.id;
    if (!targetCustomer) {
      toast.error('Vui lòng chọn khách hàng.');
      return;
    }
    if (title.trim().length < 2) {
      toast.error('Vui lòng nhập tiêu đề báo giá.');
      return;
    }
    const parsedItems = lines
      .filter((l) => l.name.trim().length > 0)
      .map((l) => ({
        name: l.name.trim(),
        quantity: Math.max(1, Number(l.quantity) || 1),
        unitPriceVnd: Math.max(0, Number(l.unitPriceVnd.replace(/[^\d]/g, '')) || 0),
        discountVnd: 0,
      }));
    if (parsedItems.length === 0) {
      toast.error('Cần ít nhất 1 dòng hàng hóa / dịch vụ.');
      return;
    }

    setSavingQuote(true);
    try {
      const res = await createSalesQuote({
        customerId: targetCustomer,
        dealId: dealId && dealId !== '__none__' ? dealId : null,
        title: title.trim(),
        status: 'SENT',
        items: parsedItems,
        taxRatePercent: Math.max(0, Number(taxRate) || 0),
        notes: notes.trim() || null,
      });
      setQuotes((prev) => [res.quote, ...prev]);
      setQuoteOpen(false);
      setTitle('');
      setNotes('');
      toast.success(`Đã tạo báo giá ${res.quote.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingQuote(false);
    }
  }

  async function handleConvertQuote(quoteId: string) {
    setBusyId(quoteId);
    try {
      const res = await convertSalesQuoteToOrder(quoteId);
      setQuotes((prev) => prev.map((q) => (q.id === quoteId ? { ...q, status: 'ACCEPTED' } : q)));
      setOrders((prev) => [res.order, ...prev]);
      toast.success(`Đã chuyển đổi thành đơn hàng ${res.order.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateInvoice(orderId: string) {
    setBusyId(orderId);
    try {
      const res = await createSalesInvoiceFromOrder(orderId);
      setInvoices((prev) => [res.invoice, ...prev]);
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, invoiceCount: o.invoiceCount + 1 } : o)),
      );
      toast.success(`Đã xuất hóa đơn ${res.invoice.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payInvoice) return;
    const amt = Number(payAmount.replace(/[^\d]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Vui lòng nhập số tiền thu hợp lệ.');
      return;
    }
    setSavingPay(true);
    try {
      const res = await recordSalesInvoicePayment(payInvoice.id, {
        amountVnd: amt,
        notes: payNote.trim() || null,
      });
      setInvoices((prev) => prev.map((inv) => (inv.id === payInvoice.id ? res.invoice : inv)));
      setPayInvoice(null);
      setPayAmount('');
      setPayNote('');
      toast.success(`Đã ghi nhận thanh toán ${formatCrmVnd(amt)} cho hóa đơn ${res.invoice.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingPay(false);
    }
  }

  async function openIssueStockDialog(ord: SalesOrderDto) {
    setIssueOrder(ord);
    setIssueQty('1');
    setIssueNote(`Xuất kho giao đơn bán hàng ${ord.code}`);
    setLoadingSupplyCatalog(true);
    try {
      const [whRes, prodRes] = await Promise.all([listSupplyWarehouses(), listSupplyProducts()]);
      setWarehouses(whRes.items);
      setSupplyProducts(prodRes.items);
      setIssueWarehouseId(whRes.items.find((w) => w.isDefault)?.id ?? whRes.items[0]?.id ?? '');
      setIssueProductId(prodRes.items[0]?.id ?? '');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setLoadingSupplyCatalog(false);
    }
  }

  async function handleIssueOrderStock(e: React.FormEvent) {
    e.preventDefault();
    if (!issueOrder) return;
    const qty = Number(issueQty);
    if (!issueProductId || !Number.isFinite(qty) || qty <= 0) {
      toast.error('Vui lòng chọn mã hàng và số lượng xuất hợp lệ.');
      return;
    }
    setSavingIssue(true);
    try {
      const res = await issueStockForSalesOrder(issueOrder.id, {
        warehouseId: issueWarehouseId || undefined,
        items: [{ productId: issueProductId, quantity: qty }],
        notes: issueNote.trim() || undefined,
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === issueOrder.id ? { ...o, status: 'DELIVERED' } : o)),
      );
      setIssueOrder(null);
      toast.success(`Đã tạo phiếu xuất kho cho đơn ${res.orderCode} và cập nhật tồn kho QSupply.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingIssue(false);
    }
  }

  const q = search.trim().toLowerCase();
  const filteredQuotes = React.useMemo(
    () =>
      quotes.filter(
        (item) =>
          !q ||
          item.code.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.customerName.toLowerCase().includes(q),
      ),
    [quotes, q],
  );
  const filteredOrders = React.useMemo(
    () =>
      orders.filter(
        (item) =>
          !q ||
          item.code.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.customerName.toLowerCase().includes(q),
      ),
    [orders, q],
  );
  const filteredInvoices = React.useMemo(
    () =>
      invoices.filter(
        (item) =>
          !q ||
          item.code.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.customerName.toLowerCase().includes(q),
      ),
    [invoices, q],
  );

  const kpis = React.useMemo(() => {
    const orderValue = orders
      .filter((o) => o.status !== 'CANCELLED')
      .reduce((sum, o) => sum + o.totalVnd, 0);
    const paidTotal = invoices.reduce((sum, inv) => sum + inv.paidVnd, 0);
    const unpaidTotal = invoices
      .filter((inv) => inv.status !== 'CANCELLED')
      .reduce((sum, inv) => sum + inv.remainingVnd, 0);
    return [
      {
        id: 'quotes',
        label: 'Báo giá đang mở',
        value: String(quotes.filter((x) => x.status === 'DRAFT' || x.status === 'SENT').length),
        note: `Tổng ${quotes.length} báo giá`,
        icon: <FileText size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
      {
        id: 'orders',
        label: 'Doanh số đơn hàng',
        value: formatCrmVnd(orderValue),
        note: `${orders.length} đơn bán hàng`,
        icon: <ShoppingBag size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
      {
        id: 'paid',
        label: 'Đã thu thực tế',
        value: formatCrmVnd(paidTotal),
        note: 'Từ hóa đơn đã thanh toán',
        icon: <CheckCircle2 size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: 'success' as const,
      },
      {
        id: 'receivable',
        label: 'Công nợ phải thu',
        value: formatCrmVnd(unpaidTotal),
        note: `${invoices.filter((i) => i.remainingVnd > 0).length} hóa đơn còn dư nợ`,
        icon: <Receipt size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: unpaidTotal > 0 ? ('warning' as const) : ('neutral' as const),
      },
    ];
  }, [quotes, orders, invoices]);

  if (loading) {
    return (
      <section aria-label="Bán hàng và Hóa đơn" {...stylex.props(styles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải dữ liệu bán hàng" />
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-label="Bán hàng và Hóa đơn" {...stylex.props(styles.page)}>
        <ErrorState title="Không tải được dữ liệu bán hàng" description={loadError} onRetry={() => void loadAll()} />
      </section>
    );
  }

  return (
    <section aria-label="Bán hàng và Hóa đơn" {...stylex.props(styles.page)}>
      <PageHeader
        title="Bán hàng & Hóa đơn"
        subtitle="Quản lý vòng đời bán hàng khép kín từ Báo giá, Đơn đặt hàng đến Xuất hóa đơn và Thu công nợ."
        actions={
          canWriteSales ? (
            <Button
              variant="primary"
              size="sm"
              icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
              label="Tạo báo giá mới"
              onClick={() => {
                if (!customerId && customers[0]) setCustomerId(customers[0].id);
                setQuoteOpen(true);
              }}
            />
          ) : undefined
        }
      />

      <KpiGrid items={kpis} ariaLabel="Tổng quan bán hàng và công nợ" />

      <Card padding={0} xstyle={styles.card}>
        <div {...stylex.props(styles.toolbar)}>
          <TabList
            value={tab}
            onChange={(v) => setTab(v as SalesTabId)}
            size="sm"
            role="tablist"
            aria-label="Chứng từ bán hàng"
          >
            <Tab
              value="quotes"
              label="Báo giá"
              endContent={<Badge variant="neutral" label={quotes.length} />}
              panelId={panelId}
            />
            <Tab
              value="orders"
              label="Đơn bán hàng"
              endContent={<Badge variant="neutral" label={orders.length} />}
              panelId={panelId}
            />
            <Tab
              value="invoices"
              label="Hóa đơn & Thu tiền"
              endContent={<Badge variant="neutral" label={invoices.length} />}
              panelId={panelId}
            />
          </TabList>
          <div {...stylex.props(styles.toolbarRight)}>
            <div {...stylex.props(styles.searchWrap)}>
              <TextInput
                type="search"
                label="Tìm chứng từ bán hàng"
                isLabelHidden
                size="sm"
                width="100%"
                hasClear
                startIcon={<Search size={14} strokeWidth={1.5} aria-hidden="true" />}
                value={search}
                onChange={setSearch}
                placeholder="Tìm mã, khách hàng..."
              />
            </div>
          </div>
        </div>

        <div id={panelId} role="tabpanel">
          {tab === 'quotes' ? (
            filteredQuotes.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<FileText size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Chưa có báo giá nào"
                  description="Tạo báo giá chi tiết cho khách hàng, sau đó chốt 1 chạm để sinh Đơn bán hàng."
                />
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Danh sách báo giá">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã báo giá</TableHeaderCell>
                      <TableHeaderCell>Tiêu đề</TableHeaderCell>
                      <TableHeaderCell>Khách hàng</TableHeaderCell>
                      <TableHeaderCell>Tổng giá trị (gồm VAT)</TableHeaderCell>
                      <TableHeaderCell>Trạng thái</TableHeaderCell>
                      <TableHeaderCell>Ngày lập</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredQuotes.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <span {...stylex.props(styles.codeText)}>{item.code}</span>
                        </TableCell>
                        <TableCell>
                          <Text weight="medium">{item.title}</Text>
                        </TableCell>
                        <TableCell>
                          <Text>{item.customerName}</Text>
                        </TableCell>
                        <TableCell>
                          <span {...stylex.props(styles.amountText)}>{formatCrmVnd(item.totalVnd)}</span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={quoteBadgeVariant(item.status)} label={QUOTE_STATUS_LABELS[item.status]} />
                        </TableCell>
                        <TableCell>
                          <Text type="supporting" color="secondary">{formatDateVi(item.createdAt)}</Text>
                        </TableCell>
                        <TableCell>
                          {canWriteSales && item.status !== 'ACCEPTED' && item.status !== 'REJECTED' ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<ArrowRight size={14} strokeWidth={1.7} aria-hidden="true" />}
                              label="Chốt → Đơn hàng"
                              isLoading={busyId === item.id}
                              onClick={() => void handleConvertQuote(item.id)}
                            />
                          ) : (
                            <Text type="supporting" color="secondary">—</Text>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : tab === 'orders' ? (
            filteredOrders.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<ShoppingBag size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Chưa có đơn bán hàng nào"
                  description="Chuyển đổi trực tiếp từ Báo giá để tạo đơn hàng xác nhận."
                />
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Danh sách đơn bán hàng">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã đơn hàng</TableHeaderCell>
                      <TableHeaderCell>Nội dung</TableHeaderCell>
                      <TableHeaderCell>Khách hàng</TableHeaderCell>
                      <TableHeaderCell>Giá trị đơn</TableHeaderCell>
                      <TableHeaderCell>Trạng thái</TableHeaderCell>
                      <TableHeaderCell>Ngày đặt</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredOrders.map((ord) => (
                      <TableRow key={ord.id}>
                        <TableCell>
                          <VStack gap={0.5}>
                            <span {...stylex.props(styles.codeText)}>{ord.code}</span>
                            {ord.quoteCode ? (
                              <Text type="supporting" color="secondary">Từ {ord.quoteCode}</Text>
                            ) : null}
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <Text weight="medium">{ord.title}</Text>
                        </TableCell>
                        <TableCell>
                          <Text>{ord.customerName}</Text>
                        </TableCell>
                        <TableCell>
                          <span {...stylex.props(styles.amountText)}>{formatCrmVnd(ord.totalVnd)}</span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={orderBadgeVariant(ord.status)} label={ORDER_STATUS_LABELS[ord.status]} />
                        </TableCell>
                        <TableCell>
                          <Text type="supporting" color="secondary">{formatDateVi(ord.orderDate)}</Text>
                        </TableCell>
                        <TableCell>
                          <HStack gap={2} wrap="wrap">
                            {canIssueStock && (ord.status === 'CONFIRMED' || ord.status === 'FULFILLING') ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<PackageMinus size={14} strokeWidth={1.7} aria-hidden="true" />}
                                label="Xuất kho"
                                onClick={() => void openIssueStockDialog(ord)}
                              />
                            ) : null}
                            {canRecordPayment && ord.status !== 'CANCELLED' ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<FileCheck2 size={14} strokeWidth={1.7} aria-hidden="true" />}
                                label={ord.invoiceCount > 0 ? `Xuất thêm HĐ (${ord.invoiceCount})` : 'Xuất hóa đơn'}
                                isLoading={busyId === ord.id}
                                onClick={() => void handleCreateInvoice(ord.id)}
                              />
                            ) : null}
                            {(!canIssueStock || (ord.status !== 'CONFIRMED' && ord.status !== 'FULFILLING')) &&
                            (!canRecordPayment || ord.status === 'CANCELLED') ? (
                              <Text type="supporting" color="secondary">—</Text>
                            ) : null}
                          </HStack>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : filteredInvoices.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<Receipt size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có hóa đơn bán hàng nào"
                description="Xuất hóa đơn từ Đơn bán hàng để theo dõi tiến độ thanh toán và công nợ."
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Danh sách hóa đơn bán hàng">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã hóa đơn</TableHeaderCell>
                    <TableHeaderCell>Khách hàng</TableHeaderCell>
                    <TableHeaderCell>Tổng phải thu</TableHeaderCell>
                    <TableHeaderCell>Đã thanh toán</TableHeaderCell>
                    <TableHeaderCell>Còn lại</TableHeaderCell>
                    <TableHeaderCell>Trạng thái</TableHeaderCell>
                    <TableHeaderCell>Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <VStack gap={0.5}>
                          <span {...stylex.props(styles.codeText)}>{inv.code}</span>
                          {inv.orderCode ? (
                            <Text type="supporting" color="secondary">Đơn {inv.orderCode}</Text>
                          ) : null}
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Text weight="medium">{inv.customerName}</Text>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatCrmVnd(inv.totalVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatCrmVnd(inv.paidVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatCrmVnd(inv.remainingVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={invoiceBadgeVariant(inv.status)} label={INVOICE_STATUS_LABELS[inv.status]} />
                      </TableCell>
                      <TableCell>
                        {canRecordPayment && inv.remainingVnd > 0 && inv.status !== 'CANCELLED' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={<Banknote size={14} strokeWidth={1.7} aria-hidden="true" />}
                            label="Ghi nhận thu tiền"
                            onClick={() => {
                              setPayInvoice(inv);
                              setPayAmount(String(inv.remainingVnd));
                              setPayNote('');
                            }}
                          />
                        ) : (
                          <Text type="supporting" color="secondary">—</Text>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </Card>

      {/* Create Quote Dialog */}
      <Dialog isOpen={quoteOpen} onOpenChange={setQuoteOpen} aria-label="Tạo báo giá mới">
        <form onSubmit={handleCreateQuote}>
          <Layout>
            <DialogHeader title="Tạo báo giá mới" />
            <LayoutContent>
              <VStack gap={4}>
                <Selector
                  label="Khách hàng"
                  width="100%"
                  value={customerId}
                  onChange={(v) => {
                    if (v) setCustomerId(v);
                  }}
                  options={customerOptions}
                  placeholder="Chọn khách hàng"
                />
                <Selector
                  label="Gắn cơ hội bán hàng (không bắt buộc)"
                  width="100%"
                  value={dealId}
                  onChange={(v) => {
                    if (v) setDealId(v);
                  }}
                  options={dealOptions}
                />
                <TextInput
                  label="Tiêu đề báo giá"
                  isRequired
                  width="100%"
                  value={title}
                  onChange={setTitle}
                  placeholder="VD: Báo giá gói phần mềm vận hành QSystem 2026"
                />
                <VStack gap={2}>
                  <HStack hAlign="between" vAlign="center">
                    <Text weight="semibold">Hạng mục hàng hóa / dịch vụ</Text>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                      label="Thêm dòng"
                      onClick={() =>
                        setLines((prev) => [
                          ...prev,
                          { key: `l${Date.now()}`, name: '', quantity: '1', unitPriceVnd: '0' },
                        ])
                      }
                    />
                  </HStack>
                  {lines.map((line) => (
                    <div key={line.key} {...stylex.props(styles.lineItemRow)}>
                      <TextInput
                        label="Tên hạng mục"
                        size="sm"
                        width="100%"
                        value={line.name}
                        onChange={(v) =>
                          setLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, name: v } : x)))
                        }
                      />
                      <TextInput
                        label="SL"
                        size="sm"
                        width="100%"
                        value={line.quantity}
                        onChange={(v) =>
                          setLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, quantity: v } : x)))
                        }
                      />
                      <TextInput
                        label="Đơn giá (VND)"
                        size="sm"
                        width="100%"
                        value={line.unitPriceVnd}
                        onChange={(v) =>
                          setLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, unitPriceVnd: v } : x)))
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                        label="Xóa"
                        isDisabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== line.key))}
                      />
                    </div>
                  ))}
                </VStack>
                <TextInput
                  label="Thuế VAT (%)"
                  width="100%"
                  value={taxRate}
                  onChange={setTaxRate}
                />
                <div {...stylex.props(styles.summaryBox)}>
                  <HStack hAlign="between">
                    <Text type="supporting" color="secondary">Tạm tính: {formatCrmVnd(quotePreviewTotal.sub)}</Text>
                    <Text type="supporting" color="secondary">VAT: {formatCrmVnd(quotePreviewTotal.vat)}</Text>
                    <Text weight="semibold">Tổng cộng: {formatCrmVnd(quotePreviewTotal.total)}</Text>
                  </HStack>
                </div>
                <TextArea label="Ghi chú báo giá" width="100%" value={notes} onChange={setNotes} />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setQuoteOpen(false)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingQuote ? 'Đang tạo...' : 'Lưu báo giá'}
                  isLoading={savingQuote}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog
        isOpen={Boolean(payInvoice)}
        onOpenChange={(open) => {
          if (!open) setPayInvoice(null);
        }}
        aria-label="Ghi nhận thu tiền hóa đơn"
      >
        <form onSubmit={handleRecordPayment}>
          <Layout>
            <DialogHeader
              title={payInvoice ? `Thu tiền · ${payInvoice.code}` : 'Ghi nhận thanh toán'}
            />
            <LayoutContent>
              <VStack gap={4}>
                {payInvoice ? (
                  <Text type="supporting" color="secondary">
                    Khách hàng: {payInvoice.customerName} · Còn phải thu: {formatCrmVnd(payInvoice.remainingVnd)}
                  </Text>
                ) : null}
                <TextInput
                  label="Số tiền đã nhận (VND)"
                  isRequired
                  width="100%"
                  value={payAmount}
                  onChange={setPayAmount}
                />
                <TextArea
                  label="Ghi chú giao dịch (số chứng từ / ngân hàng)"
                  width="100%"
                  value={payNote}
                  onChange={setPayNote}
                />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Hủy" onClick={() => setPayInvoice(null)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingPay ? 'Đang ghi nhận...' : 'Xác nhận đã thu'}
                  isLoading={savingPay}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
      {/* Stock Issue Dialog (QCRM -> QSupply) */}
      <Dialog
        isOpen={Boolean(issueOrder)}
        onOpenChange={(open) => {
          if (!open) setIssueOrder(null);
        }}
        aria-label="Xuất kho cho đơn bán hàng"
      >
        <form onSubmit={handleIssueOrderStock}>
          <Layout>
            <DialogHeader
              title={issueOrder ? `Xuất kho · ${issueOrder.code}` : 'Xuất kho đơn bán hàng'}
            />
            <LayoutContent>
              <VStack gap={4}>
                {issueOrder ? (
                  <Text type="supporting" color="secondary">
                    Khách hàng: {issueOrder.customerName} · Trừ tồn trực tiếp trên QSupply theo giá vốn bình quân gia quyền.
                  </Text>
                ) : null}
                {loadingSupplyCatalog ? (
                  <LoadingSkeleton rows={2} />
                ) : supplyProducts.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    Chưa có mã hàng nào trong danh mục QSupply. Vui lòng tạo SKU và nhập kho trước tại phân hệ QSupply.
                  </Text>
                ) : (
                  <>
                    <Selector
                      label="Kho xuất"
                      width="100%"
                      value={issueWarehouseId}
                      options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
                      onChange={(v) => setIssueWarehouseId(String(v))}
                    />
                    <Selector
                      label="Mã hàng hóa (SKU)"
                      width="100%"
                      value={issueProductId}
                      options={supplyProducts.map((p) => ({
                        value: p.id,
                        label: `${p.sku} — ${p.name} (Tồn: ${p.totalQty} ${p.unit})`,
                      }))}
                      onChange={(v) => setIssueProductId(String(v))}
                    />
                    <TextInput
                      label="Số lượng xuất"
                      isRequired
                      width="100%"
                      value={issueQty}
                      onChange={setIssueQty}
                    />
                    <TextArea
                      label="Ghi chú phiếu xuất kho"
                      width="100%"
                      value={issueNote}
                      onChange={setIssueNote}
                    />
                  </>
                )}
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setIssueOrder(null)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingIssue ? 'Đang xuất kho...' : 'Xác nhận xuất kho'}
                  isDisabled={loadingSupplyCatalog || supplyProducts.length === 0}
                  isLoading={savingIssue}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
    </section>
  );
}
