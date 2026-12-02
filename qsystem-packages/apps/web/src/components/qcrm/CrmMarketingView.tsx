'use client';

import * as React from 'react';
import {
  BarChart3,
  Megaphone,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Users,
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
import type { MarketingCampaignStatus, MarketingChannel } from '@qsystem/contracts';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../ui';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import {
  createMarketingCampaign,
  deleteMarketingCampaign,
  formatCrmVnd,
  listMarketingCampaigns,
  MARKETING_CHANNEL_LABELS,
  MARKETING_STATUS_LABELS,
  updateMarketingCampaign,
  type MarketingCampaignDto,
} from '../../features/crm/api/crm-sales-marketing.api';

type CampaignTab = 'all' | 'ACTIVE' | 'PLANNED' | 'COMPLETED';
type SelectorOptionItem = SelectorProps['options'][number];

const CHANNEL_OPTIONS: SelectorOptionItem[] = (Object.keys(MARKETING_CHANNEL_LABELS) as MarketingChannel[]).map(
  (ch) => ({ value: ch, label: MARKETING_CHANNEL_LABELS[ch] }),
);

const STATUS_OPTIONS: SelectorOptionItem[] = (Object.keys(MARKETING_STATUS_LABELS) as MarketingCampaignStatus[]).map(
  (st) => ({ value: st, label: MARKETING_STATUS_LABELS[st] }),
);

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
  formGrid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: spacingVars['--spacing-3'],
    '@media (min-width: 640px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
  },
});

function statusBadgeVariant(status: MarketingCampaignStatus): BadgeVariant {
  if (status === 'ACTIVE') return 'success';
  if (status === 'PLANNED') return 'info';
  if (status === 'PAUSED') return 'warning';
  if (status === 'CANCELLED') return 'error';
  return 'neutral';
}

function errMsg(err: unknown): string {
  if (err instanceof ApiError) return err.message || humanizeApiError(err.code, err.status);
  return 'Không thể xử lý chiến dịch marketing.';
}

export function CrmMarketingView() {
  const [campaigns, setCampaigns] = React.useState<MarketingCampaignDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<CampaignTab>('all');
  const [search, setSearch] = React.useState('');

  // Create modal
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [channel, setChannel] = React.useState<MarketingChannel>('PAID_ADS');
  const [status, setStatus] = React.useState<MarketingCampaignStatus>('ACTIVE');
  const [budgetVnd, setBudgetVnd] = React.useState('20000000');
  const [spentVnd, setSpentVnd] = React.useState('0');
  const [utmCampaign, setUtmCampaign] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const panelId = React.useId();

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listMarketingCampaigns();
      setCampaigns(res.items);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Vui lòng nhập tên chiến dịch.');
      return;
    }
    setSaving(true);
    try {
      const res = await createMarketingCampaign({
        name: name.trim(),
        channel,
        status,
        budgetVnd: Number(budgetVnd.replace(/[^\d]/g, '')) || 0,
        spentVnd: Number(spentVnd.replace(/[^\d]/g, '')) || 0,
        utmCampaign: utmCampaign.trim() || null,
        description: description.trim() || null,
      });
      setCampaigns((prev) => [res.campaign, ...prev]);
      setOpen(false);
      setName('');
      setUtmCampaign('');
      setDescription('');
      toast.success(`Đã tạo chiến dịch ${res.campaign.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(c: MarketingCampaignDto) {
    const nextStatus: MarketingCampaignStatus = c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await updateMarketingCampaign(c.id, { status: nextStatus });
      setCampaigns((prev) => prev.map((x) => (x.id === c.id ? { ...x, status: nextStatus } : x)));
      toast.success(nextStatus === 'ACTIVE' ? 'Đã kích hoạt chiến dịch.' : 'Đã tạm dừng chiến dịch.');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDelete(c: MarketingCampaignDto) {
    try {
      await deleteMarketingCampaign(c.id);
      setCampaigns((prev) => prev.filter((x) => x.id !== c.id));
      toast.success(`Đã xóa chiến dịch ${c.code}.`);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (tab !== 'all' && c.status !== tab) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.utmCampaign ?? '').toLowerCase().includes(q)
      );
    });
  }, [campaigns, tab, search]);

  const kpis = React.useMemo(() => {
    const totalBudget = campaigns.reduce((s, c) => s + c.budgetVnd, 0);
    const totalSpent = campaigns.reduce((s, c) => s + c.spentVnd, 0);
    const totalLeads = campaigns.reduce((s, c) => s + c.leadsCount, 0);
    const totalWonRev = campaigns.reduce((s, c) => s + c.wonRevenueVnd, 0);
    const overallRoi =
      totalSpent > 0 ? `${Math.round(((totalWonRev - totalSpent) / totalSpent) * 100)}%` : '—';
    return [
      {
        id: 'budget',
        label: 'Tổng ngân sách',
        value: formatCrmVnd(totalBudget),
        note: `Đã chi ${formatCrmVnd(totalSpent)}`,
        icon: <Megaphone size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
      {
        id: 'leads',
        label: 'Khách hàng (Lead)',
        value: String(totalLeads),
        note: `Từ ${campaigns.length} chiến dịch`,
        icon: <Users size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
      {
        id: 'rev',
        label: 'Doanh thu chốt',
        value: formatCrmVnd(totalWonRev),
        note: 'Từ cơ hội thắng gắn chiến dịch',
        icon: <TrendingUp size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: 'success' as const,
      },
      {
        id: 'roi',
        label: 'ROI tổng hợp',
        value: overallRoi,
        note: '(Doanh thu - Chi phí) / Chi phí',
        icon: <BarChart3 size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
    ];
  }, [campaigns]);

  if (loading) {
    return (
      <section aria-label="Chiến dịch Marketing" {...stylex.props(styles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải chiến dịch marketing" />
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-label="Chiến dịch Marketing" {...stylex.props(styles.page)}>
        <ErrorState title="Không tải được chiến dịch Marketing" description={loadError} onRetry={() => void loadAll()} />
      </section>
    );
  }

  return (
    <section aria-label="Chiến dịch Marketing" {...stylex.props(styles.page)}>
      <PageHeader
        title="Chiến dịch Marketing"
        subtitle="Điều hành chiến dịch theo kênh, kiểm soát ngân sách và đo lường tự động số Lead, Doanh thu & ROI từ QCRM."
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
            label="Tạo chiến dịch mới"
            onClick={() => setOpen(true)}
          />
        }
      />

      <KpiGrid items={kpis} ariaLabel="Hiệu quả chiến dịch Marketing" />

      <Card padding={0} xstyle={styles.card}>
        <div {...stylex.props(styles.toolbar)}>
          <TabList
            value={tab}
            onChange={(v) => setTab(v as CampaignTab)}
            size="sm"
            role="tablist"
            aria-label="Lọc trạng thái chiến dịch"
          >
            <Tab
              value="all"
              label="Tất cả"
              endContent={<Badge variant="neutral" label={campaigns.length} />}
              panelId={panelId}
            />
            <Tab
              value="ACTIVE"
              label="Đang chạy"
              endContent={<Badge variant="neutral" label={campaigns.filter((c) => c.status === 'ACTIVE').length} />}
              panelId={panelId}
            />
            <Tab
              value="PLANNED"
              label="Kế hoạch"
              endContent={<Badge variant="neutral" label={campaigns.filter((c) => c.status === 'PLANNED').length} />}
              panelId={panelId}
            />
            <Tab
              value="COMPLETED"
              label="Hoàn tất"
              endContent={<Badge variant="neutral" label={campaigns.filter((c) => c.status === 'COMPLETED').length} />}
              panelId={panelId}
            />
          </TabList>
          <div {...stylex.props(styles.toolbarRight)}>
            <div {...stylex.props(styles.searchWrap)}>
              <TextInput
                type="search"
                label="Tìm chiến dịch"
                isLabelHidden
                size="sm"
                width="100%"
                hasClear
                startIcon={<Search size={14} strokeWidth={1.5} aria-hidden="true" />}
                value={search}
                onChange={setSearch}
                placeholder="Tìm mã, tên, UTM..."
              />
            </div>
          </div>
        </div>

        <div id={panelId} role="tabpanel">
          {filtered.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<Megaphone size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có chiến dịch Marketing nào"
                description="Khởi tạo chiến dịch mới để theo dõi ngân sách, UTM và tự động quy đổi hiệu quả ROI từ các cơ hội bán hàng."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                    label="Tạo chiến dịch mới"
                    onClick={() => setOpen(true)}
                  />
                }
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Danh sách chiến dịch Marketing">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã & Tên chiến dịch</TableHeaderCell>
                    <TableHeaderCell>Kênh</TableHeaderCell>
                    <TableHeaderCell>Ngân sách / Đã chi</TableHeaderCell>
                    <TableHeaderCell>Lead / Cơ hội</TableHeaderCell>
                    <TableHeaderCell>Doanh thu & ROI</TableHeaderCell>
                    <TableHeaderCell>Trạng thái</TableHeaderCell>
                    <TableHeaderCell>Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <VStack gap={0.5}>
                          <Text weight="medium">{c.name}</Text>
                          <span {...stylex.props(styles.codeText)}>
                            {c.code}{c.utmCampaign ? ` · utm=${c.utmCampaign}` : ''}
                          </span>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Badge variant="neutral" label={MARKETING_CHANNEL_LABELS[c.channel]} />
                      </TableCell>
                      <TableCell>
                        <VStack gap={0.5}>
                          <span {...stylex.props(styles.amountText)}>{formatCrmVnd(c.budgetVnd)}</span>
                          <Text type="supporting" color="secondary">Đã chi: {formatCrmVnd(c.spentVnd)}</Text>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Text>{c.leadsCount} KH · {c.dealsCount} cơ hội</Text>
                      </TableCell>
                      <TableCell>
                        <VStack gap={0.5}>
                          <span {...stylex.props(styles.amountText)}>{formatCrmVnd(c.wonRevenueVnd)}</span>
                          <Text type="supporting" color="secondary">
                            ROI: {c.roiPercent != null ? `${c.roiPercent}%` : '—'}
                          </Text>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(c.status)} label={MARKETING_STATUS_LABELS[c.status]} />
                      </TableCell>
                      <TableCell>
                        <HStack gap={1}>
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={
                              c.status === 'ACTIVE' ? (
                                <Pause size={13} strokeWidth={1.7} aria-hidden="true" />
                              ) : (
                                <Play size={13} strokeWidth={1.7} aria-hidden="true" />
                              )
                            }
                            label={c.status === 'ACTIVE' ? 'Tạm dừng' : 'Chạy'}
                            onClick={() => void handleToggleActive(c)}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                            label="Xóa"
                            onClick={() => void handleDelete(c)}
                          />
                        </HStack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </Card>

      <Dialog isOpen={open} onOpenChange={setOpen} aria-label="Tạo chiến dịch Marketing mới">
        <form onSubmit={handleCreate}>
          <Layout>
            <DialogHeader title="Tạo chiến dịch Marketing mới" />
            <LayoutContent>
              <VStack gap={4}>
                <TextInput
                  label="Tên chiến dịch"
                  isRequired
                  width="100%"
                  value={name}
                  onChange={setName}
                  placeholder="VD: Chiến dịch Chuyển đổi số doanh nghiệp Q4"
                />
                <div {...stylex.props(styles.formGrid)}>
                  <Selector
                    label="Kênh triển khai"
                    width="100%"
                    value={channel}
                    onChange={(v) => {
                      if (v) setChannel(v as MarketingChannel);
                    }}
                    options={CHANNEL_OPTIONS}
                  />
                  <Selector
                    label="Trạng thái"
                    width="100%"
                    value={status}
                    onChange={(v) => {
                      if (v) setStatus(v as MarketingCampaignStatus);
                    }}
                    options={STATUS_OPTIONS}
                  />
                </div>
                <div {...stylex.props(styles.formGrid)}>
                  <TextInput
                    label="Ngân sách dự kiến (VND)"
                    width="100%"
                    value={budgetVnd}
                    onChange={setBudgetVnd}
                  />
                  <TextInput
                    label="Chi phí đã sử dụng (VND)"
                    width="100%"
                    value={spentVnd}
                    onChange={setSpentVnd}
                  />
                </div>
                <TextInput
                  label="Mã theo dõi UTM (utm_campaign)"
                  width="100%"
                  value={utmCampaign}
                  onChange={setUtmCampaign}
                  placeholder="VD: q4_enterprise_launch"
                />
                <TextArea
                  label="Mục tiêu & mô tả chiến dịch"
                  width="100%"
                  value={description}
                  onChange={setDescription}
                />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setOpen(false)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={saving ? 'Đang tạo...' : 'Tạo chiến dịch'}
                  isLoading={saving}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
    </section>
  );
}
