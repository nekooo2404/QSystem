'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Bookmark,
  Check,
  Clock,
  FileText,
  MessageCircle,
  Settings,
  SquareCheck,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  toast,
} from '../ui';
import {
  formatNotificationRelativeTime,
  formatNotifyStatus,
  markAllRead,
  markRead,
  notificationBody,
  notificationTitle,
  startPolling,
  type NotificationItem,
} from '../../lib/adapters/notifications.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import {
  NOTIFICATION_CHANNEL_PREFS,
  readNotificationChannelPrefs,
  writeNotificationChannelPrefs,
} from '../../lib/notifications/prefs';
import { notificationsStyles } from '../../app/(workspace)/notifications/notifications.styles';

type Kind = 'clock' | 'mention' | 'task' | 'chart' | 'doc';

interface Row {
  id: string;
  kind: Kind;
  title: string;
  desc: string;
  time: string;
  unread: boolean;
  saved?: boolean;
  priority?: boolean;
  remote?: boolean;
  statusLabel?: string;
}

interface StoredNotificationsState {
  readIds?: string[];
  savedIds?: string[];
  prefs?: boolean[];
  olderLoaded?: boolean;
}

const NOTIFICATIONS_STORAGE_KEY = 'qsystem:notifications:v1';

const SAMPLE: Row[] = [
  { id: 's1', kind: 'clock', title: 'Công việc của bạn sắp đến hạn', desc: 'CV-1004 · Duyệt yêu cầu nghỉ phép, hạn hôm nay', time: '5 phút trước', unread: true, priority: true },
  { id: 's2', kind: 'mention', title: 'Lan Anh đã nhắc đến bạn', desc: '“Anh xem giúp em tiến độ dự án QHRM nhé.”', time: '26 phút trước', unread: true, priority: true },
  { id: 's3', kind: 'task', title: 'Bạn được giao công việc mới', desc: 'Kiểm tra phân quyền người dùng QSystem', time: '1 giờ trước', unread: true, priority: true },
  { id: 's4', kind: 'chart', title: 'Dự án QCRM V2 đạt mốc 30%', desc: 'Tiến độ dự án vừa được cập nhật', time: 'Hôm qua', unread: false, priority: true, saved: true },
  { id: 's5', kind: 'doc', title: 'Báo cáo tháng 11 đã được đăng', desc: 'Tài liệu mới trong thư mục dùng chung', time: 'Hôm qua', unread: false, priority: true },
];

const OLDER_SAMPLE: Row[] = [
  { id: 's6', kind: 'task', title: 'Hoàn tất đồng bộ danh mục khách hàng QCRM', desc: '124 hồ sơ đã được cập nhật tự động', time: '2 ngày trước', unread: false },
  { id: 's7', kind: 'mention', title: 'Hoàng Nam đã bình luận về kế hoạch Q4', desc: '“Mục tiêu doanh thu và nhân sự đã chốt xong.”', time: '3 ngày trước', unread: false, saved: true },
  { id: 's8', kind: 'doc', title: 'Quy chế bảo mật dữ liệu nội bộ v2.4', desc: 'Tài liệu đã được ban hành tới toàn bộ phòng ban', time: '5 ngày trước', unread: false },
];

const ICONS: Record<Kind, React.ReactNode> = {
  clock: <Clock size={17} strokeWidth={1.6} aria-hidden="true" />,
  mention: <MessageCircle size={17} strokeWidth={1.6} aria-hidden="true" />,
  task: <SquareCheck size={17} strokeWidth={1.6} aria-hidden="true" />,
  chart: <BarChart3 size={17} strokeWidth={1.6} aria-hidden="true" />,
  doc: <FileText size={17} strokeWidth={1.6} aria-hidden="true" />,
};

const TABS = [
  { id: 'priority', label: 'Ưu tiên' },
  { id: 'all', label: 'Tất cả' },
  { id: 'unread', label: 'Chưa đọc' },
  { id: 'saved', label: 'Đã lưu' },
] as const;

const PREFS = NOTIFICATION_CHANNEL_PREFS;

function allowDevOfflineFallback(): boolean {
  return false;
}

function readStoredState(): StoredNotificationsState {
  if (typeof window === 'undefined' || !allowDevOfflineFallback()) return {};
  try {
    const raw = window.localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredNotificationsState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredState(patch: Partial<StoredNotificationsState>): void {
  if (typeof window === 'undefined' || !allowDevOfflineFallback()) return;
  try {
    const prev = readStoredState();
    window.localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify({ ...prev, ...patch }));
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

function buildFallbackRows(stored: StoredNotificationsState): Row[] {
  const readSet = new Set(Array.isArray(stored.readIds) ? stored.readIds : []);
  const savedSet = new Set(Array.isArray(stored.savedIds) ? stored.savedIds : []);
  const hasSavedOverride = Array.isArray(stored.savedIds);
  const base = stored.olderLoaded ? [...SAMPLE, ...OLDER_SAMPLE] : SAMPLE;
  return base.map((item) => ({
    ...item,
    unread: readSet.has(item.id) ? false : item.unread,
    saved: hasSavedOverride ? savedSet.has(item.id) : item.saved,
  }));
}

function toRow(item: NotificationItem, savedSet?: Set<string>): Row {
  const title = notificationTitle(item);
  const body = notificationBody(item);
  return {
    id: item.id,
    kind: 'task',
    remote: true,
    priority: true,
    title,
    desc: body,
    time: formatNotificationRelativeTime(item.createdAt),
    unread: !item.readAt,
    saved: savedSet ? savedSet.has(item.id) : false,
    statusLabel: formatNotifyStatus(item.status),
  };
}

function humanizeError(err: unknown): string {
  if (err instanceof ApiError) {
    return humanizeApiError(err.code, err.status);
  }
  const maybe = err as { code?: string; status?: number } | null;
  if (maybe && (typeof maybe.code === 'string' || typeof maybe.status === 'number')) {
    return humanizeApiError(maybe.code, maybe.status);
  }
  return humanizeApiError(undefined, undefined);
}

export interface NotificationsViewProps {
  embedded?: boolean;
}

export function NotificationsView({ embedded = false }: NotificationsViewProps) {
  const [rows, setRows] = React.useState<Row[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [tab, setTab] = React.useState<(typeof TABS)[number]['id']>('priority');
  const [prefs, setPrefs] = React.useState<boolean[]>(() => {
    const stored = readStoredState();
    return Array.isArray(stored.prefs) && stored.prefs.length === PREFS.length
      ? stored.prefs.map(Boolean)
      : readNotificationChannelPrefs();
  });
  const [olderLoaded, setOlderLoaded] = React.useState(() => Boolean(readStoredState().olderLoaded));
  const [status, setStatus] = React.useState('');
  const [pendingReadIds, setPendingReadIds] = React.useState<Record<string, boolean>>({});
  const [rowErrors, setRowErrors] = React.useState<Record<string, string>>({});
  const [markingAll, setMarkingAll] = React.useState(false);

  const firstPrefRef = React.useRef<HTMLInputElement>(null);
  const rowsRef = React.useRef<Row[]>(rows);
  rowsRef.current = rows;

  const tabIdPrefix = React.useId();
  const panelId = React.useId();

  React.useEffect(() => {
    let active = true;
    if (rowsRef.current.length === 0) {
      setLoading(true);
    }
    setLoadError(null);
    setRefreshError(null);

    const stop = startPolling(
      (next) => {
        if (!active) return;
        const stored = readStoredState();
        const savedSet =
          allowDevOfflineFallback() && Array.isArray(stored.savedIds)
            ? new Set(stored.savedIds)
            : undefined;
        setRows((Array.isArray(next) ? next : []).map((item) => toRow(item, savedSet)));
        setLoading(false);
        setLoadError(null);
        setRefreshError(null);
      },
      30_000,
      (err) => {
        if (!active) return;
        if (allowDevOfflineFallback()) {
          if (rowsRef.current.length === 0) {
            const stored = readStoredState();
            setRows(buildFallbackRows(stored));
            if (stored.olderLoaded) setOlderLoaded(true);
          }
          setLoading(false);
          return;
        }
        const message = humanizeError(err);
        setLoading(false);
        if (rowsRef.current.length > 0) {
          setRefreshError(message);
        } else {
          setLoadError(message);
        }
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, [attempt]);

  const unreadCount = rows.filter((r) => r.unread).length;
  const visible = rows.filter((r) =>
    tab === 'all' ? true : tab === 'unread' ? r.unread : tab === 'saved' ? r.saved : r.priority,
  );

  function persistDevRows(nextRows: Row[], extra?: Partial<StoredNotificationsState>) {
    if (!allowDevOfflineFallback()) return;
    writeStoredState({
      readIds: nextRows.filter((r) => !r.unread).map((r) => r.id),
      savedIds: nextRows.filter((r) => r.saved).map((r) => r.id),
      ...extra,
    });
  }

  async function readOne(row: Row) {
    if (!row.unread || pendingReadIds[row.id]) return;
    setRowErrors((prev) => {
      if (!prev[row.id]) return prev;
      const next = { ...prev };
      delete next[row.id];
      return next;
    });

    if (row.remote) {
      setPendingReadIds((prev) => ({ ...prev, [row.id]: true }));
      try {
        await markRead(row.id);
        setRows((cur) => {
          const next = cur.map((r) => (r.id === row.id ? { ...r, unread: false } : r));
          persistDevRows(next);
          return next;
        });
        setStatus(`Đã đọc: ${row.title}`);
      } catch (err) {
        const message =
          err instanceof ApiError
            ? humanizeError(err)
            : 'Chưa đánh dấu được đã đọc. Vui lòng thử lại.';
        setRowErrors((prev) => ({ ...prev, [row.id]: message }));
      } finally {
        setPendingReadIds((prev) => {
          const next = { ...prev };
          delete next[row.id];
          return next;
        });
      }
      return;
    }

    setRows((cur) => {
      const next = cur.map((r) => (r.id === row.id ? { ...r, unread: false } : r));
      persistDevRows(next);
      return next;
    });
    setStatus(`Đã đọc: ${row.title}`);
  }

  async function readEverything() {
    if (markingAll) return;
    const hasRemote = rows.some((r) => r.remote);
    if (hasRemote) {
      setMarkingAll(true);
      setRefreshError(null);
      try {
        await markAllRead();
        setRows((cur) => {
          const next = cur.map((r) => ({ ...r, unread: false }));
          persistDevRows(next);
          return next;
        });
        const msg = 'Đã đánh dấu tất cả là đã đọc.';
        setStatus(msg);
        toast.success(msg);
      } catch (err) {
        setRefreshError(humanizeError(err));
      } finally {
        setMarkingAll(false);
      }
      return;
    }

    setRows((cur) => {
      const next = cur.map((r) => ({ ...r, unread: false }));
      persistDevRows(next);
      return next;
    });
    const msg = 'Đã đánh dấu tất cả là đã đọc.';
    setStatus(msg);
    toast.success(msg);
  }

  function toggleSaved(row: Row) {
    const nextSaved = !row.saved;
    setRows((cur) => {
      const next = cur.map((r) => (r.id === row.id ? { ...r, saved: nextSaved } : r));
      persistDevRows(next);
      return next;
    });
    const msg = nextSaved ? 'Đã lưu thông báo vào mục Đã lưu.' : 'Đã bỏ lưu thông báo.';
    setStatus(msg);
    toast.success(msg);
  }

  function loadOlder() {
    if (olderLoaded || !allowDevOfflineFallback()) return;
    setRows((cur) => {
      const seen = new Set(cur.map((item) => item.id));
      const stored = readStoredState();
      const readSet = new Set(Array.isArray(stored.readIds) ? stored.readIds : []);
      const savedSet = new Set(Array.isArray(stored.savedIds) ? stored.savedIds : []);
      const hasSavedOverride = Array.isArray(stored.savedIds);
      const additions = OLDER_SAMPLE.filter((item) => !seen.has(item.id)).map((item) => ({
        ...item,
        unread: readSet.has(item.id) ? false : item.unread,
        saved: hasSavedOverride ? savedSet.has(item.id) : item.saved,
      }));
      const next = [...cur, ...additions];
      persistDevRows(next, { olderLoaded: true });
      return next;
    });
    setOlderLoaded(true);
    setTab('all');
    const msg = 'Đã tải thêm 3 thông báo trước đó.';
    setStatus(msg);
    toast.success(msg);
  }

  function focusPrefs() {
    firstPrefRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    firstPrefRef.current?.focus();
    setStatus('Đang chuyển tới cài đặt kênh thông báo.');
  }

  function retryLoad() {
    setAttempt((value) => value + 1);
  }

  const actions = (
    <HStack gap={2} wrap="wrap">
      <Button
        type="button"
        variant="secondary"
        size={embedded ? 'sm' : 'md'}
        label="Đánh dấu đã đọc"
        isDisabled={markingAll}
        icon={<Check size={15} aria-hidden="true" />}
        onClick={() => void readEverything()}
      />
      <Button
        type="button"
        variant="secondary"
        size={embedded ? 'sm' : 'md'}
        label="Cài đặt"
        icon={<Settings size={15} aria-hidden="true" />}
        onClick={focusPrefs}
      />
    </HStack>
  );

  return (
    <section
      aria-label={embedded ? 'Thông báo' : 'Trung tâm thông báo'}
      {...stylex.props(notificationsStyles.page)}
    >
      {embedded ? (
        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <VStack gap={1}>
            <Heading level={2}>Thông báo</Heading>
            <Text as="p" type="supporting" color="secondary">
              Không bỏ lỡ những cập nhật quan trọng từ QSystem
            </Text>
          </VStack>
          {actions}
        </HStack>
      ) : (
        <PageHeader
          title="Trung tâm thông báo"
          subtitle="Không bỏ lỡ những cập nhật quan trọng từ QSystem"
          actions={actions}
        />
      )}

      {status ? (
        <VisuallyHidden as="div">
          <p role="status">{status}</p>
        </VisuallyHidden>
      ) : null}

      <div {...stylex.props(notificationsStyles.grid)}>
        <Card padding={0} xstyle={notificationsStyles.listCard}>
          <div
            style={{
              paddingBlock: 14,
              paddingInline: 20,
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <Heading level={embedded ? 3 : 2}>Hộp thư thông báo</Heading>
          </div>
          <div {...stylex.props(notificationsStyles.tabsWrap)}>
            <TabList
              value={tab}
              onChange={(nextTab) => setTab(nextTab as (typeof TABS)[number]['id'])}
              size="md"
              role="tablist"
              aria-label="Lọc thông báo"
            >
              {TABS.map((t) => (
                <Tab
                  key={t.id}
                  id={`${tabIdPrefix}-${t.id}`}
                  value={t.id}
                  label={t.label}
                  panelId={panelId}
                  endContent={
                    t.id === 'priority' ? (
                      <Badge label={unreadCount} variant={unreadCount > 0 ? 'info' : 'neutral'} />
                    ) : undefined
                  }
                />
              ))}
            </TabList>
          </div>

          <div
            id={panelId}
            role="tabpanel"
            aria-labelledby={`${tabIdPrefix}-${tab}`}
          >
            {refreshError ? (
              <div role="alert" {...stylex.props(notificationsStyles.refreshBannerWrap)}>
                <Banner
                  status="error"
                  title={refreshError}
                  endContent={
                    <Button label="Thử lại" variant="secondary" size="sm" onClick={retryLoad} />
                  }
                />
              </div>
            ) : null}

            {loading && rows.length === 0 ? (
              <div {...stylex.props(notificationsStyles.stateWrap)}>
                <LoadingSkeleton rows={4} label="Đang tải thông báo" />
              </div>
            ) : loadError && rows.length === 0 ? (
              <div {...stylex.props(notificationsStyles.stateWrap)}>
                <ErrorState description={loadError} onRetry={retryLoad} />
              </div>
            ) : (
              <ul aria-label="Danh sách thông báo" {...stylex.props(notificationsStyles.itemsList)}>
                {visible.length === 0 ? (
                  <li {...stylex.props(notificationsStyles.stateWrap)}>
                    <EmptyState
                      inline
                      icon={<Bell size={20} strokeWidth={1.6} aria-hidden="true" />}
                      title="Bạn đã cập nhật mọi thông báo"
                      description="Thông báo mới từ công việc, nhân sự, khách hàng và bảng tin sẽ xuất hiện tại đây."
                    />
                  </li>
                ) : (
                  visible.map((row) => {
                    const rowPending = Boolean(pendingReadIds[row.id]);
                    const rowErr = rowErrors[row.id];
                    return (
                      <li
                        key={row.id}
                        data-unread={row.unread}
                        {...stylex.props(
                          notificationsStyles.itemRow,
                          row.unread && notificationsStyles.itemRowUnread,
                        )}
                      >
                        <div {...stylex.props(notificationsStyles.itemMainCol)}>
                          <button
                            type="button"
                            disabled={rowPending}
                            onClick={() => void readOne(row)}
                            {...stylex.props(
                              notificationsStyles.itemTrigger,
                              rowPending && notificationsStyles.itemTriggerBusy,
                            )}
                          >
                            <span
                              aria-hidden="true"
                              {...stylex.props(
                                notificationsStyles.itemIcon,
                                row.kind === 'clock' && notificationsStyles.itemIconPriority,
                              )}
                            >
                              {ICONS[row.kind]}
                            </span>
                            <div {...stylex.props(notificationsStyles.itemTextWrap)}>
                              <Text as="p" weight="semibold">
                                {row.title}
                              </Text>
                              {row.desc ? (
                                <Text as="p" type="supporting" color="secondary">
                                  {row.desc}
                                </Text>
                              ) : null}
                            </div>
                          </button>
                          {rowErr ? (
                            <div role="alert" {...stylex.props(notificationsStyles.itemErrorText)}>
                              <Text as="p" type="supporting" color="inherit">
                                {rowErr}
                              </Text>
                            </div>
                          ) : null}
                        </div>

                        <div {...stylex.props(notificationsStyles.itemMeta)}>
                          {row.statusLabel ? (
                            <Badge label={row.statusLabel} variant="neutral" />
                          ) : null}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            isIconOnly
                            aria-pressed={Boolean(row.saved)}
                            label={row.saved ? 'Bỏ lưu thông báo' : 'Lưu thông báo'}
                            icon={
                              <Bookmark
                                size={14}
                                strokeWidth={1.7}
                                fill={row.saved ? 'currentColor' : 'none'}
                                aria-hidden="true"
                              />
                            }
                            onClick={() => toggleSaved(row)}
                          />
                          <Text
                            as="span"
                            type="supporting"
                            color="secondary"
                            hasTabularNumbers
                            xstyle={notificationsStyles.itemTime}
                          >
                            {row.time}
                          </Text>
                          {row.unread ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              isIconOnly
                              isDisabled={rowPending}
                              label="Đánh dấu đã đọc"
                              icon={<StatusDot variant="accent" label="Chưa đọc" />}
                              onClick={() => void readOne(row)}
                            />
                          ) : null}
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </div>

          {allowDevOfflineFallback() ? (
            <div {...stylex.props(notificationsStyles.moreFooter)}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                isDisabled={olderLoaded}
                label={
                  olderLoaded
                    ? 'Đã hiển thị toàn bộ thông báo trước đó'
                    : 'Xem các thông báo trước đó'
                }
                endContent={olderLoaded ? undefined : <ArrowRight size={13} aria-hidden="true" />}
                onClick={loadOlder}
              />
            </div>
          ) : null}
        </Card>

        <aside {...stylex.props(notificationsStyles.aside)}>
          <Card padding={5} xstyle={notificationsStyles.sideCard}>
            <VStack gap={3}>
              <VStack gap={1}>
                <Heading level={embedded ? 3 : 2}>Quản lý thông báo</Heading>
                <Text as="p" type="supporting" color="secondary">
                  Chọn các cập nhật bạn muốn nhận từ từng phân hệ.
                </Text>
              </VStack>
              <ul {...stylex.props(notificationsStyles.prefsList)}>
                {PREFS.map((label, i) => (
                  <li key={label} {...stylex.props(notificationsStyles.prefRow)}>
                    <Switch
                      ref={i === 0 ? firstPrefRef : undefined}
                      label={label}
                      labelPosition="start"
                      labelSpacing="spread"
                      width="100%"
                      size="sm"
                      value={prefs[i]}
                      onChange={(nextOn) => {
                        setPrefs((cur) => {
                          const next = cur.map((v, j) => (j === i ? nextOn : v));
                          writeStoredState({ prefs: next });
                          writeNotificationChannelPrefs(next);
                          return next;
                        });
                        setStatus(`${label}: ${nextOn ? 'Đã bật' : 'Đã tắt'}.`);
                      }}
                    />
                  </li>
                ))}
              </ul>
            </VStack>
          </Card>

          <Card padding={5} xstyle={notificationsStyles.sideCard}>
            <VStack gap={2}>
              <Heading level={embedded ? 3 : 2}>Cần chú ý</Heading>
              <Link href="/?view=overdue" {...stylex.props(notificationsStyles.overdueLink)}>
                Công việc quá hạn
              </Link>
              <Text as="p" type="supporting" color="secondary">
                Hoàn thành hoặc cập nhật thời hạn để không bỏ lỡ tiến độ.
              </Text>
            </VStack>
          </Card>
        </aside>
      </div>
    </section>
  );
}
