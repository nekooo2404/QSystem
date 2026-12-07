'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Building2,
  CheckCircle2,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Truck,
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
  spacingVars,
  textSizeVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import type { PurchaseOrderStatus, StockMovementType } from '@qsystem/contracts';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../../../components/ui';
import { ApiError } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  createProduct,
  createPurchaseOrder,
  createStockMovement,
  createSupplier,
  formatSupplyVnd,
  listProducts,
  listPurchaseOrders,
  listStockMovements,
  listSuppliers,
  listWarehouses,
  MOVEMENT_TYPE_LABELS,
  PO_STATUS_LABELS,
  receivePurchaseOrder,
  type ProductCatalogDto,
  type PurchaseOrderDto,
  type StockMovementDto,
  type SupplierDto,
  type WarehouseDto,
} from '../api/supply.api';

type SupplyMuc = 'tong-quan' | 'ton-kho' | 'xuat-nhap-ton' | 'nha-cung-cap' | 'mua-hang';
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
    width: '240px',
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
  formGrid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: spacingVars['--spacing-3'],
    '@media (min-width: 640px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
  },
});

function movementBadgeVariant(type: StockMovementType): BadgeVariant {
  if (type === 'RECEIPT') return 'success';
  if (type === 'ISSUE') return 'warning';
  return 'info';
}

function poBadgeVariant(status: PurchaseOrderStatus): BadgeVariant {
  if (status === 'RECEIVED') return 'success';
  if (status === 'ORDERED') return 'info';
  if (status === 'CANCELLED') return 'error';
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
  return 'Không thể thực hiện thao tác kho/mua hàng.';
}

function useSafeSearchParams() {
  try {
    return useSearchParams();
  } catch {
    return null;
  }
}

export function SupplyWorkspace() {
  const router = useRouter();
  const searchParams = useSafeSearchParams();
  const { me } = useSession();

  const rawMuc = searchParams?.get('muc');
  const activeMuc: SupplyMuc =
    rawMuc === 'tong-quan' || rawMuc === 'xuat-nhap-ton' || rawMuc === 'nha-cung-cap' || rawMuc === 'mua-hang'
      ? rawMuc
      : 'ton-kho';

  const canWarehouse = me?.role === 'DIRECTOR' || me?.role === 'MANAGER' || me?.role === 'WAREHOUSE';
  const canBuyer = me?.role === 'DIRECTOR' || me?.role === 'MANAGER' || me?.role === 'BUYER';
  const canReceivePo = canWarehouse || canBuyer;

  const [warehouses, setWarehouses] = React.useState<WarehouseDto[]>([]);
  const [products, setProducts] = React.useState<ProductCatalogDto[]>([]);
  const [movements, setMovements] = React.useState<StockMovementDto[]>([]);
  const [suppliers, setSuppliers] = React.useState<SupplierDto[]>([]);
  const [orders, setOrders] = React.useState<PurchaseOrderDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');
  const [busyPoId, setBusyPoId] = React.useState<string | null>(null);

  // Create Product dialog
  const [prodOpen, setProdOpen] = React.useState(false);
  const [sku, setSku] = React.useState('');
  const [prodName, setProdName] = React.useState('');
  const [prodCategory, setProdCategory] = React.useState('Thiết bị');
  const [prodUnit, setProdUnit] = React.useState('Cái');
  const [salePrice, setSalePrice] = React.useState('0');
  const [minStock, setMinStock] = React.useState('5');
  const [savingProd, setSavingProd] = React.useState(false);

  // Create Movement dialog
  const [mvOpen, setMvOpen] = React.useState(false);
  const [mvType, setMvType] = React.useState<StockMovementType>('RECEIPT');
  const [mvWarehouseId, setMvWarehouseId] = React.useState('');
  const [mvProductId, setMvProductId] = React.useState('');
  const [mvQty, setMvQty] = React.useState('10');
  const [mvCost, setMvCost] = React.useState('0');
  const [mvNotes, setMvNotes] = React.useState('');
  const [savingMv, setSavingMv] = React.useState(false);

  // Create Supplier dialog
  const [supOpen, setSupOpen] = React.useState(false);
  const [supName, setSupName] = React.useState('');
  const [supTax, setSupTax] = React.useState('');
  const [supContact, setSupContact] = React.useState('');
  const [supPhone, setSupPhone] = React.useState('');
  const [supEmail, setSupEmail] = React.useState('');
  const [savingSup, setSavingSup] = React.useState(false);

  // Create PO dialog
  const [poOpen, setPoOpen] = React.useState(false);
  const [poSupplierId, setPoSupplierId] = React.useState('');
  const [poTitle, setPoTitle] = React.useState('');
  const [poProductId, setPoProductId] = React.useState('');
  const [poQty, setPoQty] = React.useState('10');
  const [poUnitCost, setPoUnitCost] = React.useState('0');
  const [poNotes, setPoNotes] = React.useState('');
  const [savingPo, setSavingPo] = React.useState(false);

  const panelId = React.useId();

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [wRes, pRes, mRes, sRes, poRes] = await Promise.all([
        listWarehouses(),
        listProducts(),
        listStockMovements(),
        listSuppliers(),
        listPurchaseOrders(),
      ]);
      setWarehouses(wRes.items);
      setProducts(pRes.items);
      setMovements(mRes.items);
      setSuppliers(sRes.items);
      setOrders(poRes.items);
      if (wRes.items[0]) setMvWarehouseId((cur) => cur || wRes.items[0].id);
      if (pRes.items[0]) {
        setMvProductId((cur) => cur || pRes.items[0].id);
        setPoProductId((cur) => cur || pRes.items[0].id);
      }
      if (sRes.items[0]) setPoSupplierId((cur) => cur || sRes.items[0].id);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function switchMuc(next: SupplyMuc) {
    router.push(next === 'ton-kho' ? '/supply' : `/supply?muc=${next}`);
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (sku.trim().length < 2 || prodName.trim().length < 2) {
      toast.error('Vui lòng nhập mã SKU và tên hàng hóa.');
      return;
    }
    setSavingProd(true);
    try {
      const res = await createProduct({
        sku: sku.trim().toUpperCase(),
        name: prodName.trim(),
        category: prodCategory.trim() || 'Hàng hóa',
        unit: prodUnit.trim() || 'Cái',
        salePriceVnd: Number(salePrice.replace(/[^\d]/g, '')) || 0,
        minStockQty: Number(minStock) || 0,
      });
      setProducts((prev) => [res.product, ...prev]);
      setProdOpen(false);
      setSku('');
      setProdName('');
      toast.success(`Đã thêm hàng hóa ${res.product.sku}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingProd(false);
    }
  }

  async function handleCreateMovement(e: React.FormEvent) {
    e.preventDefault();
    const targetWh = mvWarehouseId || warehouses[0]?.id;
    const targetProd = mvProductId || products[0]?.id;
    if (!targetWh || !targetProd) {
      toast.error('Vui lòng chọn kho và hàng hóa.');
      return;
    }
    setSavingMv(true);
    try {
      const res = await createStockMovement({
        type: mvType,
        warehouseId: targetWh,
        productId: targetProd,
        quantity: Number(mvQty) || 0,
        unitCostVnd: mvType === 'RECEIPT' ? Number(mvCost.replace(/[^\d]/g, '')) || 0 : undefined,
        notes: mvNotes.trim() || null,
      });
      setMvOpen(false);
      setMvNotes('');
      toast.success(`Đã ghi nhận phiếu ${res.movement.code}.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingMv(false);
    }
  }

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (supName.trim().length < 2) {
      toast.error('Vui lòng nhập tên nhà cung cấp.');
      return;
    }
    setSavingSup(true);
    try {
      const res = await createSupplier({
        name: supName.trim(),
        taxCode: supTax.trim() || null,
        contactName: supContact.trim() || null,
        phone: supPhone.trim() || null,
        email: supEmail.trim() || null,
      });
      setSuppliers((prev) => [res.supplier, ...prev]);
      setSupOpen(false);
      setSupName('');
      setSupTax('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      toast.success(`Đã thêm nhà cung cấp ${res.supplier.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingSup(false);
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    const targetSup = poSupplierId || suppliers[0]?.id;
    const targetProd = products.find((p) => p.id === (poProductId || products[0]?.id));
    if (!targetSup || !targetProd || poTitle.trim().length < 2) {
      toast.error('Vui lòng chọn nhà cung cấp, hàng hóa và nhập tiêu đề PO.');
      return;
    }
    setSavingPo(true);
    try {
      const res = await createPurchaseOrder({
        supplierId: targetSup,
        warehouseId: warehouses[0]?.id ?? null,
        title: poTitle.trim(),
        items: [
          {
            productId: targetProd.id,
            sku: targetProd.sku,
            name: targetProd.name,
            quantity: Math.max(1, Number(poQty) || 1),
            unitCostVnd: Math.max(0, Number(poUnitCost.replace(/[^\d]/g, '')) || 0),
          },
        ],
        notes: poNotes.trim() || null,
      });
      setOrders((prev) => [res.purchaseOrder, ...prev]);
      setPoOpen(false);
      setPoTitle('');
      setPoNotes('');
      toast.success(`Đã tạo đơn mua hàng ${res.purchaseOrder.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingPo(false);
    }
  }

  async function handleReceivePo(poId: string) {
    setBusyPoId(poId);
    try {
      const res = await receivePurchaseOrder(poId);
      toast.success(`Đã nhận hàng ${res.purchaseOrder.code} và cập nhật tồn kho bình quân.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyPoId(null);
    }
  }

  const q = search.trim().toLowerCase();
  const filteredProducts = React.useMemo(
    () =>
      products.filter(
        (p) => !q || p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q),
      ),
    [products, q],
  );
  const filteredMovements = React.useMemo(
    () =>
      movements.filter(
        (m) => !q || m.code.toLowerCase().includes(q) || m.productSku.toLowerCase().includes(q) || m.productName.toLowerCase().includes(q),
      ),
    [movements, q],
  );
  const filteredSuppliers = React.useMemo(
    () =>
      suppliers.filter(
        (s) => !q || s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || (s.taxCode ?? '').toLowerCase().includes(q),
      ),
    [suppliers, q],
  );
  const filteredOrders = React.useMemo(
    () =>
      orders.filter(
        (o) => !q || o.code.toLowerCase().includes(q) || o.title.toLowerCase().includes(q) || o.supplierName.toLowerCase().includes(q),
      ),
    [orders, q],
  );

  const kpis = React.useMemo(() => {
    const totalUnits = products.reduce((s, p) => s + p.totalQty, 0);
    const totalInventoryValue = products.reduce((s, p) => s + p.totalValueVnd, 0);
    const lowStockCount = products.filter((p) => p.isLowStock).length;
    const openPoCount = orders.filter((o) => o.status === 'ORDERED').length;
    return [
      {
        id: 'skus',
        label: 'Danh mục SKU',
        value: String(products.length),
        note: `Tổng ${totalUnits} đơn vị tồn`,
        icon: <Package size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
      {
        id: 'val',
        label: 'Giá trị tồn kho',
        value: formatSupplyVnd(totalInventoryValue),
        note: 'Bình quân gia quyền tức thời',
        icon: <CheckCircle2 size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: 'success' as const,
      },
      {
        id: 'low',
        label: 'Cảnh báo tồn thấp',
        value: String(lowStockCount),
        note: 'SKU chạm hoặc dưới định mức',
        icon: <AlertTriangle size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: lowStockCount > 0 ? ('warning' as const) : ('neutral' as const),
      },
      {
        id: 'po',
        label: 'Đơn mua chờ nhận',
        value: String(openPoCount),
        note: `${suppliers.length} nhà cung cấp đang hoạt động`,
        icon: <ShoppingCart size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
    ];
  }, [products, orders, suppliers.length]);

  const warehouseOptions: SelectorOptionItem[] = warehouses.map((w) => ({
    value: w.id,
    label: `${w.name} (${w.code})`,
  }));
  const productOptions: SelectorOptionItem[] = products.map((p) => ({
    value: p.id,
    label: `${p.sku} · ${p.name}`,
  }));
  const supplierOptions: SelectorOptionItem[] = suppliers.map((s) => ({
    value: s.id,
    label: `${s.name} (${s.code})`,
  }));

  if (loading) {
    return (
      <section aria-label="Kho và Mua hàng" {...stylex.props(styles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải dữ liệu QSupply" />
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-label="Kho và Mua hàng" {...stylex.props(styles.page)}>
        <ErrorState title="Không tải được phân hệ QSupply" description={loadError} onRetry={() => void loadAll()} />
      </section>
    );
  }

  return (
    <section aria-label="Kho và Mua hàng" {...stylex.props(styles.page)}>
      <PageHeader
        title="Kho & Mua hàng"
        actions={
          <HStack gap={2}>
            {activeMuc === 'nha-cung-cap' && canBuyer ? (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
                label="Thêm nhà cung cấp"
                onClick={() => setSupOpen(true)}
              />
            ) : activeMuc === 'mua-hang' && canBuyer ? (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
                label="Tạo đơn mua hàng (PO)"
                onClick={() => setPoOpen(true)}
              />
            ) : (
              <>
                {canWarehouse ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ArrowDownToLine size={14} strokeWidth={1.7} aria-hidden="true" />}
                    label="Lập phiếu Nhập/Xuất"
                    onClick={() => setMvOpen(true)}
                  />
                ) : null}
                {canWarehouse || canBuyer ? (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
                    label="Thêm hàng hóa"
                    onClick={() => setProdOpen(true)}
                  />
                ) : null}
              </>
            )}
          </HStack>
        }
      />

      <TabList
        value={activeMuc}
        onChange={(v) => switchMuc(v as SupplyMuc)}
        size="sm"
        role="tablist"
        aria-label="Chuyên mục QSupply"
      >
        <Tab value="tong-quan" label="Tổng quan" panelId={panelId} />
        <Tab value="ton-kho" label="Hàng hóa & Tồn kho" endContent={<Badge variant="neutral" label={products.length} />} panelId={panelId} />
        <Tab value="xuat-nhap-ton" label="Xuất – Nhập – Tồn" endContent={<Badge variant="neutral" label={movements.length} />} panelId={panelId} />
        <Tab value="nha-cung-cap" label="Nhà cung cấp" endContent={<Badge variant="neutral" label={suppliers.length} />} panelId={panelId} />
        <Tab value="mua-hang" label="Mua hàng (PO)" endContent={<Badge variant="neutral" label={orders.length} />} panelId={panelId} />
      </TabList>

      {activeMuc === 'tong-quan' ? (
        <VStack gap={4}>
          <KpiGrid items={kpis} ariaLabel="Tổng quan kho và mua hàng" />
          <Card padding={4} xstyle={styles.card}>
            <VStack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                <Text weight="semibold">Cảnh báo tồn kho thấp & Đơn mua hàng đang mở</Text>
                <Button
                  size="sm"
                  variant="secondary"
                  label="Xem danh mục tồn kho"
                  onClick={() => switchMuc('ton-kho')}
                />
              </HStack>
              {products.filter((p) => p.isLowStock).length === 0 ? (
                <EmptyState
                  inline
                  title="Tồn kho đang ở mức an toàn"
                  description="Chưa có mặt hàng nào dưới ngưỡng tồn tối thiểu."
                />
              ) : (
                <Table density="balanced" dividers="rows">
                  <TableHeader>
                    <TableRow isHeaderRow>
                      <TableHeaderCell>Mã SKU</TableHeaderCell>
                      <TableHeaderCell>Tên hàng hóa</TableHeaderCell>
                      <TableHeaderCell>Tồn thực tế</TableHeaderCell>
                      <TableHeaderCell>Giá trị tồn</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products
                      .filter((p) => p.isLowStock)
                      .slice(0, 6)
                      .map((p) => (
                        <TableRow key={p.id}>
                          <TableCell>
                            <Text size="sm" weight="semibold" hasTabularNumbers>
                              {p.sku}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm">{p.name}</Text>
                          </TableCell>
                          <TableCell>
                            <Badge variant="warning" label={`${p.totalQty} ${p.unit}`} />
                          </TableCell>
                          <TableCell>
                            <Text size="sm" color="secondary" hasTabularNumbers>
                              {formatSupplyVnd(p.totalValueVnd)}
                            </Text>
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              )}
            </VStack>
          </Card>
        </VStack>
      ) : (
      <Card padding={0} xstyle={styles.card}>
        <div {...stylex.props(styles.toolbar)}>
          <Text weight="semibold">
            {activeMuc === 'ton-kho'
              ? 'Danh mục hàng hóa & Tồn kho thực tế'
              : activeMuc === 'xuat-nhap-ton'
                ? 'Sổ chi tiết Xuất – Nhập – Tồn'
                : activeMuc === 'nha-cung-cap'
                  ? 'Danh bạ nhà cung cấp'
                  : 'Danh sách Đơn đặt mua hàng (PO)'}
          </Text>
          <div {...stylex.props(styles.searchWrap)}>
            <TextInput
              type="search"
              label="Tìm kiếm trong QSupply"
              isLabelHidden
              size="sm"
              width="100%"
              hasClear
              startIcon={<Search size={14} strokeWidth={1.5} aria-hidden="true" />}
              value={search}
              onChange={setSearch}
              placeholder="Tìm mã, tên hàng, NCC..."
            />
          </div>
        </div>

        <div id={panelId} role="tabpanel">
          {activeMuc === 'ton-kho' ? (
            filteredProducts.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<Package size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Chưa có hàng hóa nào trong kho"
                  description="Thêm mã hàng hóa (SKU), sau đó lập phiếu nhập kho hoặc nhận hàng từ đơn mua hàng (PO)."
                />
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Bảng tồn kho hàng hóa">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã SKU</TableHeaderCell>
                      <TableHeaderCell>Tên hàng hóa</TableHeaderCell>
                      <TableHeaderCell>ĐVT</TableHeaderCell>
                      <TableHeaderCell>Tồn kho</TableHeaderCell>
                      <TableHeaderCell>Giá vốn BQ</TableHeaderCell>
                      <TableHeaderCell>Giá trị tồn</TableHeaderCell>
                      <TableHeaderCell>Trạng thái</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredProducts.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell><span {...stylex.props(styles.codeText)}>{p.sku}</span></TableCell>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text weight="medium">{p.name}</Text>
                            <Text type="supporting" color="secondary">{p.category}</Text>
                          </VStack>
                        </TableCell>
                        <TableCell><Text>{p.unit}</Text></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{p.totalQty}</span></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatSupplyVnd(p.avgUnitCostVnd)}</span></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatSupplyVnd(p.totalValueVnd)}</span></TableCell>
                        <TableCell>
                          <Badge
                            variant={p.isLowStock ? 'warning' : 'success'}
                            label={p.isLowStock ? 'Sắp hết hàng' : 'Đủ tồn kho'}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : activeMuc === 'xuat-nhap-ton' ? (
            filteredMovements.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<Truck size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Chưa có phiếu xuất nhập kho nào"
                  description="Mọi giao dịch nhập kho, xuất kho bán hàng hoặc kiểm kê điều chỉnh đều được ghi nhận tại đây."
                />
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Sổ phiếu xuất nhập tồn">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Số phiếu</TableHeaderCell>
                      <TableHeaderCell>Loại</TableHeaderCell>
                      <TableHeaderCell>Hàng hóa</TableHeaderCell>
                      <TableHeaderCell>Biến động</TableHeaderCell>
                      <TableHeaderCell>Đơn giá</TableHeaderCell>
                      <TableHeaderCell>Tồn sau / BQ sau</TableHeaderCell>
                      <TableHeaderCell>Ngày ghi sổ</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredMovements.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell>
                          <VStack gap={0.5}>
                            <span {...stylex.props(styles.codeText)}>{m.code}</span>
                            {m.referenceCode ? (
                              <Text type="supporting" color="secondary">Tham chiếu: {m.referenceCode}</Text>
                            ) : null}
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <Badge variant={movementBadgeVariant(m.type)} label={MOVEMENT_TYPE_LABELS[m.type]} />
                        </TableCell>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text weight="medium">{m.productName}</Text>
                            <span {...stylex.props(styles.codeText)}>{m.productSku} · {m.warehouseName}</span>
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <span {...stylex.props(styles.amountText)}>
                            {m.quantityDelta > 0 ? `+${m.quantityDelta}` : String(m.quantityDelta)} {m.unit}
                          </span>
                        </TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatSupplyVnd(m.unitCostVnd)}</span></TableCell>
                        <TableCell>
                          <Text type="supporting" color="secondary">
                            {m.balanceAfter} {m.unit} · {formatSupplyVnd(m.avgCostAfter)}
                          </Text>
                        </TableCell>
                        <TableCell><Text type="supporting" color="secondary">{formatDateVi(m.createdAt)}</Text></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : activeMuc === 'nha-cung-cap' ? (
            filteredSuppliers.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<Building2 size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Chưa có nhà cung cấp nào"
                  description="Lưu danh bạ nhà cung cấp để tạo đơn đặt mua (PO) và theo dõi lịch sử nhập hàng."
                />
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Danh sách nhà cung cấp">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã NCC</TableHeaderCell>
                      <TableHeaderCell>Tên nhà cung cấp</TableHeaderCell>
                      <TableHeaderCell>Mã số thuế</TableHeaderCell>
                      <TableHeaderCell>Liên hệ</TableHeaderCell>
                      <TableHeaderCell>Số đơn PO</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSuppliers.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell><span {...stylex.props(styles.codeText)}>{s.code}</span></TableCell>
                        <TableCell><Text weight="medium">{s.name}</Text></TableCell>
                        <TableCell><Text type="supporting" color="secondary">{s.taxCode ?? '—'}</Text></TableCell>
                        <TableCell>
                          <Text type="supporting" color="secondary">
                            {[s.contactName, s.phone, s.email].filter(Boolean).join(' · ') || '—'}
                          </Text>
                        </TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{s.orderCount}</span></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : filteredOrders.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<ShoppingCart size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có đơn mua hàng (PO) nào"
                description="Tạo đơn đặt mua gửi nhà cung cấp, sau đó nhấn Nhận hàng để tự động sinh phiếu nhập kho."
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Danh sách đơn mua hàng PO">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã PO</TableHeaderCell>
                    <TableHeaderCell>Nội dung đơn mua</TableHeaderCell>
                    <TableHeaderCell>Nhà cung cấp</TableHeaderCell>
                    <TableHeaderCell>Tổng giá trị</TableHeaderCell>
                    <TableHeaderCell>Trạng thái</TableHeaderCell>
                    <TableHeaderCell>Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredOrders.map((po) => (
                    <TableRow key={po.id}>
                      <TableCell><span {...stylex.props(styles.codeText)}>{po.code}</span></TableCell>
                      <TableCell><Text weight="medium">{po.title}</Text></TableCell>
                      <TableCell><Text>{po.supplierName}</Text></TableCell>
                      <TableCell><span {...stylex.props(styles.amountText)}>{formatSupplyVnd(po.totalVnd)}</span></TableCell>
                      <TableCell>
                        <Badge variant={poBadgeVariant(po.status)} label={PO_STATUS_LABELS[po.status]} />
                      </TableCell>
                      <TableCell>
                        {canReceivePo && po.status === 'ORDERED' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={<ArrowDownToLine size={14} strokeWidth={1.7} aria-hidden="true" />}
                            label="Nhận hàng → Nhập kho"
                            isLoading={busyPoId === po.id}
                            onClick={() => void handleReceivePo(po.id)}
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
      )}

      {/* Add Product Dialog */}
      <Dialog isOpen={prodOpen} onOpenChange={setProdOpen} aria-label="Thêm hàng hóa mới">
        <form onSubmit={handleCreateProduct}>
          <Layout>
            <DialogHeader title="Thêm hàng hóa / SKU mới" />
            <LayoutContent>
              <VStack gap={4}>
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput label="Mã SKU" isRequired width="100%" value={sku} onChange={setSku} placeholder="VD: LAP-MBP-14" />
                  <TextInput label="Nhóm hàng" width="100%" value={prodCategory} onChange={setProdCategory} />
                </div>
                <TextInput label="Tên hàng hóa" isRequired width="100%" value={prodName} onChange={setProdName} placeholder="VD: MacBook Pro 14 M4" />
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput label="Đơn vị tính" width="100%" value={prodUnit} onChange={setProdUnit} />
                  <TextInput label="Định mức tồn tối thiểu" width="100%" value={minStock} onChange={setMinStock} />
                </div>
                <TextInput label="Giá bán đề xuất (VND)" width="100%" value={salePrice} onChange={setSalePrice} />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setProdOpen(false)} />
                <Button type="submit" variant="primary" label={savingProd ? 'Đang lưu...' : 'Lưu hàng hóa'} isLoading={savingProd} />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Create Stock Movement Dialog */}
      <Dialog isOpen={mvOpen} onOpenChange={setMvOpen} aria-label="Lập phiếu xuất nhập kho">
        <form onSubmit={handleCreateMovement}>
          <Layout>
            <DialogHeader title="Lập phiếu Nhập / Xuất kho" />
            <LayoutContent>
              <VStack gap={4}>
                <Selector
                  label="Loại phiếu"
                  width="100%"
                  value={mvType}
                  onChange={(v) => {
                    if (v) setMvType(v as StockMovementType);
                  }}
                  options={[
                    { value: 'RECEIPT', label: 'Phiếu nhập kho (PNK)' },
                    { value: 'ISSUE', label: 'Phiếu xuất kho (PXK)' },
                    { value: 'ADJUSTMENT', label: 'Phiếu kiểm kê điều chỉnh (PKK)' },
                  ]}
                />
                <Selector
                  label="Kho bãi"
                  width="100%"
                  value={mvWarehouseId}
                  onChange={(v) => {
                    if (v) setMvWarehouseId(v);
                  }}
                  options={warehouseOptions}
                />
                <Selector
                  label="Hàng hóa (SKU)"
                  width="100%"
                  value={mvProductId}
                  onChange={(v) => {
                    if (v) setMvProductId(v);
                  }}
                  options={productOptions}
                />
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput label="Số lượng" isRequired width="100%" value={mvQty} onChange={setMvQty} />
                  {mvType !== 'ISSUE' ? (
                    <TextInput label="Đơn giá nhập (VND)" width="100%" value={mvCost} onChange={setMvCost} />
                  ) : null}
                </div>
                <TextArea label="Ghi chú phiếu kho" width="100%" value={mvNotes} onChange={setMvNotes} />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Hủy" onClick={() => setMvOpen(false)} />
                <Button
                  type="submit"
                  variant="primary"
                  icon={mvType === 'ISSUE' ? <ArrowUpFromLine size={14} strokeWidth={1.7} aria-hidden="true" /> : <ArrowDownToLine size={14} strokeWidth={1.7} aria-hidden="true" />}
                  label={savingMv ? 'Đang ghi sổ...' : 'Ghi sổ kho'}
                  isLoading={savingMv}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Create Supplier Dialog */}
      <Dialog isOpen={supOpen} onOpenChange={setSupOpen} aria-label="Thêm nhà cung cấp">
        <form onSubmit={handleCreateSupplier}>
          <Layout>
            <DialogHeader title="Thêm nhà cung cấp mới" />
            <LayoutContent>
              <VStack gap={4}>
                <TextInput label="Tên nhà cung cấp" isRequired width="100%" value={supName} onChange={setSupName} placeholder="VD: Công ty TNHH Phân phối FPT" />
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput label="Mã số thuế" width="100%" value={supTax} onChange={setSupTax} />
                  <TextInput label="Người liên hệ" width="100%" value={supContact} onChange={setSupContact} />
                </div>
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput label="Số điện thoại" width="100%" value={supPhone} onChange={setSupPhone} />
                  <TextInput label="Email" width="100%" value={supEmail} onChange={setSupEmail} />
                </div>
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setSupOpen(false)} />
                <Button type="submit" variant="primary" label={savingSup ? 'Đang lưu...' : 'Lưu NCC'} isLoading={savingSup} />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Create PO Dialog */}
      <Dialog isOpen={poOpen} onOpenChange={setPoOpen} aria-label="Tạo đơn mua hàng (PO)">
        <form onSubmit={handleCreatePo}>
          <Layout>
            <DialogHeader title="Tạo đơn đặt mua hàng (PO)" />
            <LayoutContent>
              <VStack gap={4}>
                <Selector
                  label="Nhà cung cấp"
                  width="100%"
                  value={poSupplierId}
                  onChange={(v) => {
                    if (v) setPoSupplierId(v);
                  }}
                  options={supplierOptions}
                  placeholder="Chọn nhà cung cấp"
                />
                <TextInput label="Tiêu đề đơn mua hàng" isRequired width="100%" value={poTitle} onChange={setPoTitle} placeholder="VD: Nhập lô thiết bị văn phòng tháng 12" />
                <Selector
                  label="Hàng hóa đặt mua"
                  width="100%"
                  value={poProductId}
                  onChange={(v) => {
                    if (v) setPoProductId(v);
                  }}
                  options={productOptions}
                  placeholder="Chọn mã SKU"
                />
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput label="Số lượng đặt" isRequired width="100%" value={poQty} onChange={setPoQty} />
                  <TextInput label="Đơn giá mua (VND)" isRequired width="100%" value={poUnitCost} onChange={setPoUnitCost} />
                </div>
                <TextArea label="Ghi chú đơn mua hàng" width="100%" value={poNotes} onChange={setPoNotes} />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Hủy" onClick={() => setPoOpen(false)} />
                <Button type="submit" variant="primary" label={savingPo ? 'Đang tạo...' : 'Tạo PO'} isLoading={savingPo} />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
    </section>
  );
}
