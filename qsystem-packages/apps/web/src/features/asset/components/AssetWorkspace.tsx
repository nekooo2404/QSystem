'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Calculator,
  CheckCircle2,
  GitBranch,
  HardDrive,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
  Wrench,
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
import type { AssetMaintenanceStatus, AssetStatus } from '@qsystem/contracts';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../../../components/ui';
import { ApiError } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  addAssetMaintenance,
  ASSET_STATUS_LABELS,
  assignAsset,
  createAsset,
  formatAssetVnd,
  listAssets,
  listAssetSources,
  returnAsset,
  runMonthlyDepreciation,
  type AssetDto,
  type AssetFlowSourceDto,
  type AssetSummaryDto,
} from '../api/asset.api';

type AssetTabId = 'overview' | 'assets' | 'depreciation' | 'sources';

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

function statusBadgeVariant(status: AssetStatus): BadgeVariant {
  if (status === 'AVAILABLE') return 'success';
  if (status === 'ASSIGNED') return 'info';
  if (status === 'MAINTENANCE') return 'warning';
  return 'neutral';
}

function errMsg(err: unknown): string {
  if (err instanceof ApiError) return err.message || humanizeApiError(err.code, err.status);
  return 'Không thể xử lý yêu cầu quản lý tài sản.';
}

function resolveTab(muc: string | null): AssetTabId {
  if (muc === 'tong-quan') return 'overview';
  if (muc === 'khau-hao') return 'depreciation';
  if (muc === 'lien-thong') return 'sources';
  return 'assets';
}

function currentMonthIso(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const EMPTY_SUMMARY: AssetSummaryDto = {
  totalCount: 0,
  assignedCount: 0,
  availableCount: 0,
  maintenanceCount: 0,
  totalCostVnd: 0,
  totalAccumulatedDepreciationVnd: 0,
  totalNetBookValueVnd: 0,
};

export function AssetWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me } = useSession();

  const canWrite = me?.role === 'DIRECTOR' || me?.role === 'MANAGER' || me?.role === 'ASSET_MANAGER';
  const canRunDepreciation =
    me?.role === 'DIRECTOR' || me?.role === 'ASSET_MANAGER' || me?.role === 'ACCOUNTANT';

  const tab = resolveTab(searchParams.get('muc'));
  const panelId = React.useId();

  const [assets, setAssets] = React.useState<AssetDto[]>([]);
  const [summary, setSummary] = React.useState<AssetSummaryDto>(EMPTY_SUMMARY);
  const [sources, setSources] = React.useState<AssetFlowSourceDto[]>([]);
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Create Asset dialog
  const [createOpen, setCreateOpen] = React.useState(false);
  const [assetName, setAssetName] = React.useState('');
  const [assetCode, setAssetCode] = React.useState('');
  const [assetCategory, setAssetCategory] = React.useState('Thiết bị CNTT');
  const [assetSerial, setAssetSerial] = React.useState('');
  const [purchaseDate, setPurchaseDate] = React.useState(todayIso());
  const [purchaseCost, setPurchaseCost] = React.useState('24000000');
  const [salvageValue, setSalvageValue] = React.useState('0');
  const [usefulLife, setUsefulLife] = React.useState('36');
  const [assetLocation, setAssetLocation] = React.useState('Văn phòng chính');
  const [assetFlowRef, setAssetFlowRef] = React.useState<string | null>(null);
  const [savingCreate, setSavingCreate] = React.useState(false);

  // Assign dialog
  const [assignTarget, setAssignTarget] = React.useState<AssetDto | null>(null);
  const [assigneeName, setAssigneeName] = React.useState('');
  const [assigneeDept, setAssigneeDept] = React.useState('');
  const [assignNote, setAssignNote] = React.useState('');
  const [savingAssign, setSavingAssign] = React.useState(false);

  // Maintenance dialog
  const [maintTarget, setMaintTarget] = React.useState<AssetDto | null>(null);
  const [maintTitle, setMaintTitle] = React.useState('');
  const [maintVendor, setMaintVendor] = React.useState('');
  const [maintCost, setMaintCost] = React.useState('0');
  const [maintDate, setMaintDate] = React.useState(todayIso());
  const [maintStatus, setMaintStatus] = React.useState<AssetMaintenanceStatus>('COMPLETED');
  const [savingMaint, setSavingMaint] = React.useState(false);

  // Depreciation month
  const [depMonth, setDepMonth] = React.useState(currentMonthIso());
  const [runningDep, setRunningDep] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [assetRes, sourceRes] = await Promise.all([
        listAssets(),
        canWrite ? listAssetSources().catch(() => ({ flowRequests: [] })) : Promise.resolve({ flowRequests: [] }),
      ]);
      setAssets(assetRes.items);
      setSummary(assetRes.summary);
      setSources(sourceRes.flowRequests);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [canWrite]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function handleTabChange(next: string) {
    if (next === 'overview') router.push('/assets?muc=tong-quan');
    else if (next === 'depreciation') router.push('/assets?muc=khau-hao');
    else if (next === 'sources') router.push('/assets?muc=lien-thong');
    else router.push('/assets');
  }

  async function handleCreateAsset(e: React.FormEvent) {
    e.preventDefault();
    setSavingCreate(true);
    try {
      await createAsset({
        code: assetCode.trim() || undefined,
        name: assetName.trim(),
        category: assetCategory.trim() || 'Thiết bị CNTT',
        serialNumber: assetSerial.trim() || null,
        purchaseDate: purchaseDate.trim(),
        purchaseCostVnd: Number(purchaseCost.replace(/[^\d]/g, '')) || 0,
        salvageValueVnd: Number(salvageValue.replace(/[^\d]/g, '')) || 0,
        usefulLifeMonths: Math.max(1, Number(usefulLife) || 36),
        location: assetLocation.trim() || null,
        flowRequestId: assetFlowRef,
      });
      setCreateOpen(false);
      setAssetName('');
      setAssetCode('');
      setAssetSerial('');
      setAssetFlowRef(null);
      toast.success('Đã ghi nhận hồ sơ tài sản mới.');
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingCreate(false);
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!assignTarget) return;
    setSavingAssign(true);
    try {
      await assignAsset(assignTarget.id, {
        assigneeName: assigneeName.trim(),
        departmentName: assigneeDept.trim() || null,
        conditionNote: assignNote.trim() || null,
      });
      setAssignTarget(null);
      setAssigneeName('');
      setAssigneeDept('');
      setAssignNote('');
      toast.success(`Đã cấp phát tài sản ${assignTarget.code}.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingAssign(false);
    }
  }

  async function handleReturn(asset: AssetDto) {
    setBusyId(asset.id);
    try {
      await returnAsset(asset.id, { conditionNote: 'Thu hồi về kho tài sản' });
      toast.success(`Đã thu hồi tài sản ${asset.code} về trạng thái Sẵn sàng.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleMaintenance(e: React.FormEvent) {
    e.preventDefault();
    if (!maintTarget) return;
    setSavingMaint(true);
    try {
      await addAssetMaintenance(maintTarget.id, {
        title: maintTitle.trim(),
        vendorName: maintVendor.trim() || null,
        costVnd: Number(maintCost.replace(/[^\d]/g, '')) || 0,
        maintenanceDate: maintDate.trim(),
        status: maintStatus,
      });
      setMaintTarget(null);
      setMaintTitle('');
      setMaintVendor('');
      setMaintCost('0');
      toast.success(`Đã cập nhật lịch sử bảo trì cho ${maintTarget.code}.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingMaint(false);
    }
  }

  async function handleRunDepreciation() {
    setRunningDep(true);
    try {
      const res = await runMonthlyDepreciation(depMonth.trim());
      if (res.processedCount === 0) {
        toast.info(`Kỳ ${res.month} không có tài sản mới cần trích khấu hao.`);
      } else {
        toast.success(
          `Đã trích khấu hao kỳ ${res.month} cho ${res.processedCount} tài sản (${formatAssetVnd(res.totalDepreciatedVnd)}).`,
        );
      }
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setRunningDep(false);
    }
  }

  const filteredAssets = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (a.assignedUserName ?? '').toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q),
    );
  }, [assets, search]);

  return (
    <section {...stylex.props(styles.page)} aria-label="Phân hệ Quản lý Tài sản QAsset">
      <PageHeader
        title="Quản lý Tài sản"
        actions={
          <HStack gap={2} wrap="wrap">
            {canRunDepreciation ? (
              <Button
                variant="secondary"
                icon={<Calculator size={15} strokeWidth={1.7} aria-hidden="true" />}
                label={runningDep ? 'Đang chạy khấu hao...' : `Chạy khấu hao ${depMonth}`}
                isLoading={runningDep}
                onClick={() => void handleRunDepreciation()}
              />
            ) : null}
            {canWrite ? (
              <Button
                variant="primary"
                icon={<Plus size={15} strokeWidth={1.8} aria-hidden="true" />}
                label="Thêm tài sản"
                onClick={() => {
                  setAssetFlowRef(null);
                  setCreateOpen(true);
                }}
              />
            ) : null}
          </HStack>
        }
      />

      <TabList
        value={tab}
        onChange={(v) => handleTabChange(String(v))}
        size="sm"
        role="tablist"
        aria-label="Điều hướng phân hệ QAsset"
      >
        <Tab value="overview" label="Tổng quan" panelId={panelId} />
        <Tab
          value="assets"
          label="Danh sách tài sản"
          endContent={<Badge variant="neutral" label={assets.length} />}
          panelId={panelId}
        />
        <Tab value="depreciation" label="Khấu hao đường thẳng" panelId={panelId} />
        {canWrite ? (
          <Tab
            value="sources"
            label="Đề xuất từ QFlow"
            endContent={<Badge variant="neutral" label={sources.length} />}
            panelId={panelId}
          />
        ) : null}
      </TabList>

      {loadError ? (
        <ErrorState title="Không tải được phân hệ QAsset" description={loadError} onRetry={() => void loadAll()} />
      ) : loading ? (
        <LoadingSkeleton rows={5} label="Đang tải danh sách tài sản" />
      ) : tab === 'overview' ? (
        <VStack gap={4}>
          <KpiGrid
            ariaLabel="Tổng quan quản lý tài sản"
            items={[
              {
                id: 'total-assets',
                label: 'Tổng số tài sản',
                value: String(summary.totalCount),
                note: `${summary.assignedCount} đang cấp phát · ${summary.availableCount} sẵn sàng`,
                icon: <HardDrive size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
              {
                id: 'total-cost',
                label: 'Tổng nguyên giá',
                value: formatAssetVnd(summary.totalCostVnd),
                note: 'Toàn bộ tài sản đang quản lý',
                icon: <Calculator size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
              {
                id: 'acc-dep',
                label: 'Khấu hao lũy kế',
                value: formatAssetVnd(summary.totalAccumulatedDepreciationVnd),
                note: 'Phương pháp đường thẳng theo tháng',
                tone: 'warning',
                icon: <Wrench size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
              {
                id: 'nbv',
                label: 'Giá trị còn lại (NBV)',
                value: formatAssetVnd(summary.totalNetBookValueVnd),
                note: `${summary.maintenanceCount} tài sản đang bảo trì`,
                tone: 'success',
                icon: <CheckCircle2 size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
            ]}
          />
          <Card padding={4} xstyle={styles.card}>
            <VStack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                <Text weight="semibold">Tài sản đang vận hành gần đây</Text>
                <Button
                  size="sm"
                  variant="secondary"
                  label="Mở danh sách tài sản"
                  onClick={() => handleTabChange('assets')}
                />
              </HStack>
              {assets.length === 0 ? (
                <EmptyState inline title="Chưa có tài sản nào được ghi nhận" />
              ) : (
                <Table density="balanced" dividers="rows">
                  <TableHeader>
                    <TableRow isHeaderRow>
                      <TableHeaderCell>Mã TS</TableHeaderCell>
                      <TableHeaderCell>Tên tài sản</TableHeaderCell>
                      <TableHeaderCell>Người giữ</TableHeaderCell>
                      <TableHeaderCell>Giá trị còn lại</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {assets.slice(0, 5).map((asset) => (
                      <TableRow key={asset.id}>
                        <TableCell>
                          <Text size="sm" weight="semibold" hasTabularNumbers>
                            {asset.code}
                          </Text>
                        </TableCell>
                        <TableCell>
                          <Text size="sm">{asset.name}</Text>
                        </TableCell>
                        <TableCell>
                          <Text size="sm" color="secondary">
                            {asset.assignedUserName ?? 'Chưa cấp phát'}
                          </Text>
                        </TableCell>
                        <TableCell>
                          <Text size="sm" weight="medium" hasTabularNumbers>
                            {formatAssetVnd(asset.netBookValueVnd)}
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
      ) : tab === 'assets' ? (
        <Card padding={0} xstyle={styles.card}>
          <div {...stylex.props(styles.toolbar)}>
            <Text weight="semibold">Hồ sơ tài sản & Trạng thái cấp phát</Text>
            <div {...stylex.props(styles.searchWrap)}>
              <TextInput
                type="search"
                label="Tìm mã tài sản, tên thiết bị hoặc người giữ"
                isLabelHidden
                size="sm"
                hasClear
                placeholder="Tìm mã, tên tài sản, người giữ..."
                startIcon={<Search size={14} strokeWidth={1.6} aria-hidden="true" />}
                value={search}
                onChange={setSearch}
                width="100%"
              />
            </div>
          </div>
          {filteredAssets.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<HardDrive size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có tài sản nào được ghi nhận"
                description="Tạo hồ sơ thiết bị để bắt đầu theo dõi cấp phát nhân sự, bảo trì và trích khấu hao hàng tháng."
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Bảng danh sách tài sản">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã tài sản</TableHeaderCell>
                    <TableHeaderCell>Tên tài sản / Danh mục</TableHeaderCell>
                    <TableHeaderCell>Người sử dụng</TableHeaderCell>
                    <TableHeaderCell>Nguyên giá</TableHeaderCell>
                    <TableHeaderCell>Giá trị còn lại</TableHeaderCell>
                    <TableHeaderCell>Trạng thái</TableHeaderCell>
                    <TableHeaderCell>Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAssets.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <span {...stylex.props(styles.codeText)}>{a.code}</span>
                      </TableCell>
                      <TableCell>
                        <VStack gap={0.5}>
                          <Text weight="medium">{a.name}</Text>
                          <Text type="supporting" color="secondary">
                            {a.category}
                            {a.serialNumber ? ` · SN: ${a.serialNumber}` : ''}
                          </Text>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        {a.assignedUserName ? (
                          <VStack gap={0.5}>
                            <Text>{a.assignedUserName}</Text>
                            {a.assignedDepartmentName ? (
                              <Text type="supporting" color="secondary">{a.assignedDepartmentName}</Text>
                            ) : null}
                          </VStack>
                        ) : (
                          <Text type="supporting" color="secondary">Tại kho ({a.location || 'Văn phòng'})</Text>
                        )}
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatAssetVnd(a.purchaseCostVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatAssetVnd(a.netBookValueVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(a.status)} label={ASSET_STATUS_LABELS[a.status]} />
                      </TableCell>
                      <TableCell>
                        {canWrite && a.status !== 'RETIRED' ? (
                          <HStack gap={2} wrap="wrap">
                            {a.status === 'ASSIGNED' ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<RotateCcw size={13} strokeWidth={1.7} aria-hidden="true" />}
                                label="Thu hồi"
                                isLoading={busyId === a.id}
                                onClick={() => void handleReturn(a)}
                              />
                            ) : (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<UserCheck size={13} strokeWidth={1.7} aria-hidden="true" />}
                                label="Cấp phát"
                                onClick={() => setAssignTarget(a)}
                              />
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Wrench size={13} strokeWidth={1.7} aria-hidden="true" />}
                              label="Bảo trì"
                              onClick={() => setMaintTarget(a)}
                            />
                          </HStack>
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
        </Card>
      ) : tab === 'depreciation' ? (
        <Card padding={0} xstyle={styles.card}>
          <div {...stylex.props(styles.toolbar)}>
            <Text weight="semibold">Bảng theo dõi khấu hao đường thẳng theo tháng</Text>
            {canRunDepreciation ? (
              <HStack gap={2}>
                <TextInput
                  label="Kỳ khấu hao (YYYY-MM)"
                  isLabelHidden
                  size="sm"
                  placeholder="YYYY-MM"
                  value={depMonth}
                  onChange={setDepMonth}
                  width="130px"
                />
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Calculator size={14} strokeWidth={1.7} aria-hidden="true" />}
                  label="Trích khấu hao kỳ này"
                  isLoading={runningDep}
                  onClick={() => void handleRunDepreciation()}
                />
              </HStack>
            ) : null}
          </div>
          {assets.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<Calculator size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có dữ liệu khấu hao"
                description="Khi thêm tài sản, hệ thống tự tính mức khấu hao đường thẳng hàng tháng = (Nguyên giá − Giá trị thu hồi) / Số tháng sử dụng."
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Bảng khấu hao tài sản">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã TS</TableHeaderCell>
                    <TableHeaderCell>Tài sản</TableHeaderCell>
                    <TableHeaderCell>Thời gian SD</TableHeaderCell>
                    <TableHeaderCell>Khấu hao / tháng</TableHeaderCell>
                    <TableHeaderCell>Khấu hao lũy kế</TableHeaderCell>
                    <TableHeaderCell>Giá trị còn lại</TableHeaderCell>
                    <TableHeaderCell>Kỳ chạy gần nhất</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {assets.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <span {...stylex.props(styles.codeText)}>{a.code}</span>
                      </TableCell>
                      <TableCell>
                        <Text weight="medium">{a.name}</Text>
                      </TableCell>
                      <TableCell>
                        <Text>{a.usefulLifeMonths} tháng</Text>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatAssetVnd(a.monthlyDepreciationVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatAssetVnd(a.accumulatedDepreciationVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatAssetVnd(a.netBookValueVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <Text type="supporting" color="secondary">{a.lastDepreciationMonth ?? 'Chưa trích'}</Text>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      ) : (
        <Card padding={0} xstyle={styles.card}>
          <div {...stylex.props(styles.toolbar)}>
            <Text weight="semibold">Đề xuất cấp phát tài sản đã duyệt từ QFlow</Text>
          </div>
          {sources.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<GitBranch size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có đề xuất cấp tài sản chờ xử lý"
                description="Các đơn xin cấp tài sản được phê duyệt từ phân hệ QFlow sẽ hiển thị tại đây để ghi nhận tài sản 1 chạm."
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Đề xuất cấp tài sản từ QFlow">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã đơn</TableHeaderCell>
                    <TableHeaderCell>Nội dung đề xuất</TableHeaderCell>
                    <TableHeaderCell>Người đề nghị</TableHeaderCell>
                    <TableHeaderCell>Dự toán</TableHeaderCell>
                    <TableHeaderCell>Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sources.map((req) => (
                    <TableRow key={req.id}>
                      <TableCell>
                        <span {...stylex.props(styles.codeText)}>{req.code}</span>
                      </TableCell>
                      <TableCell>
                        <Text weight="medium">{req.title}</Text>
                      </TableCell>
                      <TableCell>
                        <Text>{req.requesterName}{req.departmentName ? ` · ${req.departmentName}` : ''}</Text>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>{formatAssetVnd(req.amountVnd)}</span>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Tạo hồ sơ tài sản"
                          onClick={() => {
                            setAssetName(req.title);
                            setPurchaseCost(String(req.amountVnd || 0));
                            setAssetFlowRef(req.id);
                            setCreateOpen(true);
                          }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      )}

      {/* Create Asset Dialog */}
      <Dialog isOpen={createOpen} onOpenChange={setCreateOpen} aria-label="Thêm hồ sơ tài sản mới">
        <form onSubmit={handleCreateAsset}>
          <Layout>
            <DialogHeader title="Thêm hồ sơ tài sản mới" />
            <LayoutContent>
              <VStack gap={3}>
                <TextInput
                  label="Tên tài sản / thiết bị"
                  isRequired
                  width="100%"
                  placeholder="VD: MacBook Pro 14 M4"
                  value={assetName}
                  onChange={setAssetName}
                />
                <HStack gap={3}>
                  <TextInput
                    label="Mã tài sản (tự sinh nếu bỏ trống)"
                    width="100%"
                    placeholder="VD: TS-MBP01"
                    value={assetCode}
                    onChange={setAssetCode}
                  />
                  <TextInput
                    label="Danh mục"
                    width="100%"
                    value={assetCategory}
                    onChange={setAssetCategory}
                  />
                </HStack>
                <HStack gap={3}>
                  <TextInput
                    label="Số Serial / Biển số"
                    width="100%"
                    value={assetSerial}
                    onChange={setAssetSerial}
                  />
                  <TextInput
                    label="Ngày mua (YYYY-MM-DD)"
                    isRequired
                    width="100%"
                    value={purchaseDate}
                    onChange={setPurchaseDate}
                  />
                </HStack>
                <HStack gap={3}>
                  <TextInput
                    label="Nguyên giá (VND)"
                    isRequired
                    width="100%"
                    value={purchaseCost}
                    onChange={setPurchaseCost}
                  />
                  <TextInput
                    label="Giá trị thu hồi (VND)"
                    width="100%"
                    value={salvageValue}
                    onChange={setSalvageValue}
                  />
                  <TextInput
                    label="Số tháng khấu hao"
                    isRequired
                    width="100%"
                    value={usefulLife}
                    onChange={setUsefulLife}
                  />
                </HStack>
                <TextInput
                  label="Vị trí lưu trữ"
                  width="100%"
                  value={assetLocation}
                  onChange={setAssetLocation}
                />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setCreateOpen(false)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingCreate ? 'Đang lưu...' : 'Lưu tài sản'}
                  isLoading={savingCreate}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Assign Asset Dialog */}
      <Dialog
        isOpen={Boolean(assignTarget)}
        onOpenChange={(open) => {
          if (!open) setAssignTarget(null);
        }}
        aria-label="Cấp phát tài sản"
      >
        <form onSubmit={handleAssign}>
          <Layout>
            <DialogHeader title={assignTarget ? `Cấp phát · ${assignTarget.code}` : 'Cấp phát tài sản'} />
            <LayoutContent>
              <VStack gap={3}>
                <TextInput
                  label="Họ tên người nhận"
                  isRequired
                  width="100%"
                  placeholder="VD: Nguyễn Minh Anh"
                  value={assigneeName}
                  onChange={setAssigneeName}
                />
                <TextInput
                  label="Phòng ban"
                  width="100%"
                  placeholder="VD: Phòng Kỹ thuật"
                  value={assigneeDept}
                  onChange={setAssigneeDept}
                />
                <TextArea
                  label="Tình trạng bàn giao"
                  width="100%"
                  value={assignNote}
                  onChange={setAssignNote}
                />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Hủy" onClick={() => setAssignTarget(null)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingAssign ? 'Đang cấp phát...' : 'Xác nhận cấp phát'}
                  isLoading={savingAssign}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Maintenance Log Dialog */}
      <Dialog
        isOpen={Boolean(maintTarget)}
        onOpenChange={(open) => {
          if (!open) setMaintTarget(null);
        }}
        aria-label="Ghi nhận bảo trì tài sản"
      >
        <form onSubmit={handleMaintenance}>
          <Layout>
            <DialogHeader title={maintTarget ? `Bảo trì · ${maintTarget.code}` : 'Nhật ký bảo trì'} />
            <LayoutContent>
              <VStack gap={3}>
                <TextInput
                  label="Nội dung bảo trì / sửa chữa"
                  isRequired
                  width="100%"
                  placeholder="VD: Vệ sinh máy & thay pin chính hãng"
                  value={maintTitle}
                  onChange={setMaintTitle}
                />
                <HStack gap={3}>
                  <TextInput
                    label="Đơn vị thực hiện"
                    width="100%"
                    value={maintVendor}
                    onChange={setMaintVendor}
                  />
                  <TextInput
                    label="Chi phí (VND)"
                    width="100%"
                    value={maintCost}
                    onChange={setMaintCost}
                  />
                </HStack>
                <HStack gap={3}>
                  <TextInput
                    label="Ngày thực hiện (YYYY-MM-DD)"
                    isRequired
                    width="100%"
                    value={maintDate}
                    onChange={setMaintDate}
                  />
                  <Selector
                    label="Trạng thái"
                    width="100%"
                    value={maintStatus}
                    options={[
                      { value: 'COMPLETED', label: 'Đã hoàn tất' },
                      { value: 'IN_PROGRESS', label: 'Đang sửa chữa' },
                      { value: 'SCHEDULED', label: 'Đã lên lịch' },
                    ]}
                    onChange={(v) => setMaintStatus(v as AssetMaintenanceStatus)}
                  />
                </HStack>
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Hủy" onClick={() => setMaintTarget(null)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingMaint ? 'Đang lưu...' : 'Lưu nhật ký'}
                  isLoading={savingMaint}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
    </section>
  );
}
