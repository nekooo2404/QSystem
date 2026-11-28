'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Award,
  Banknote,
  Briefcase,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import type { HrmCandidateStage, HrmContractType, MeResponse } from '@qsystem/contracts';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, WorkspaceSkeleton, toast } from '../ui';
import {
  formatVnd,
  getHrmAnalyticsDashboard,
  getHrmGovernanceOverview,
  HRM_CANDIDATE_STAGE_LABELS,
  HRM_CONTRACT_TYPE_LABELS,
  HRM_PAYROLL_STATUS_LABELS,
  purgeHrmExpiredData,
  setHrmLegalHold,
  type HrmAnalyticsDashboard,
  type HrmGovernanceOverview,
} from '../../lib/adapters/hrm.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function defaultMonthString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  PERSONAL_DATA_EXPORT: 'Tải xuống dữ liệu cá nhân',
  ACCOUNT_DELETION_REQUESTED: 'Yêu cầu xóa tài khoản (chờ 30 ngày)',
  ACCOUNT_DELETION_CANCELLED: 'Hủy yêu cầu xóa tài khoản',
  LEGAL_HOLD_UPDATED: 'Cập nhật cờ lưu giữ pháp lý',
  DATA_RETENTION_PURGE_RUN: 'Chạy dọn dữ liệu hết hạn',
};

const USER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  SUSPENDED: 'Tạm khóa',
  DEACTIVATED: 'Đã vô hiệu hóa',
};

export interface QhrmAnalyticsProps {
  me: MeResponse;
}

export function QhrmAnalytics({ me }: QhrmAnalyticsProps) {
  const isDirector = me.role === 'DIRECTOR';
  const [activeTab, setActiveTab] = React.useState<'analytics' | 'governance'>('analytics');
  const [month, setMonth] = React.useState(defaultMonthString);
  const [data, setData] = React.useState<HrmAnalyticsDashboard | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [gov, setGov] = React.useState<HrmGovernanceOverview | null>(null);
  const [loadingGov, setLoadingGov] = React.useState(false);
  const [purging, setPurging] = React.useState(false);

  const payrollCaptionId = React.useId();
  const govCaptionId = React.useId();

  const loadAnalytics = React.useCallback((ym: string) => {
    setLoading(true);
    setLoadError(null);
    void getHrmAnalyticsDashboard(ym)
      .then((res) => {
        setData(res);
        setLoadError(null);
      })
      .catch((err) => {
        const message = errMsg(err);
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => setLoading(false));
  }, []);

  const loadGovernance = React.useCallback(() => {
    if (!isDirector) return;
    setLoadingGov(true);
    void getHrmGovernanceOverview()
      .then((res) => setGov(res))
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoadingGov(false));
  }, [isDirector]);

  React.useEffect(() => {
    loadAnalytics(month);
  }, [month, loadAnalytics]);

  React.useEffect(() => {
    if (isDirector && activeTab === 'governance') {
      loadGovernance();
    }
  }, [isDirector, activeTab, loadGovernance]);

  function handleExportJson() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-hrm-${data.month}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Đã xuất bao-cao-hrm-${data.month}.json`);
  }

  function handleExportCsv() {
    if (!data) return;
    const rows = [
      ['Chỉ tiêu', 'Giá trị'],
      ['Kỳ báo cáo', data.month],
      ['Tổng nhân sự', String(data.headcount.total)],
      ['Nhân sự đang hoạt động', String(data.headcount.active)],
      ['Hợp đồng đang hiệu lực', String(data.contracts.activeTotal)],
      ['Hợp đồng sắp hết hạn (30 ngày)', String(data.contracts.expiringSoon30Days.length)],
      ['Bản ghi chấm công trong tháng', String(data.attendanceAndLeave.presentRecords)],
      ['Lượt đi muộn', String(data.attendanceAndLeave.lateRecords)],
      ['Giờ OT đã duyệt', String(data.attendanceAndLeave.approvedOtHours)],
      ['Quỹ lương Gross kỳ chọn', String(data.payroll.current?.totalGrossVnd ?? 0)],
      ['Quỹ lương Net kỳ chọn', String(data.payroll.current?.totalNetVnd ?? 0)],
      ['Vị trí đang tuyển', String(data.recruitment.openJobs)],
      ['Tổng hồ sơ ứng viên', String(data.recruitment.totalCandidates)],
      ['Đã tuyển', String(data.recruitment.hiredCount)],
      ['Điểm hiệu suất trung bình', String(data.performanceAndTraining.avgFinalScore ?? 'N/A')],
      ['Chứng nhận đào tạo đã cấp', String(data.performanceAndTraining.certificatesIssued)],
    ];
    const csv = `\uFEFF${rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-hrm-${data.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Đã xuất bao-cao-hrm-${data.month}.csv`);
  }

  async function handleToggleLegalHold(userId: string, nextHold: boolean) {
    try {
      await setHrmLegalHold(
        userId,
        nextHold,
        nextHold ? 'Lưu giữ pháp lý / thanh tra nội bộ' : undefined,
      );
      toast.success(nextHold ? 'Đã bật cờ lưu giữ pháp lý' : 'Đã gỡ cờ lưu giữ pháp lý');
      loadGovernance();
      loadAnalytics(month);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleRunPurge() {
    setPurging(true);
    try {
      const res = await purgeHrmExpiredData();
      toast.success(
        `Đã dọn ${res.purgedPosts} bài viết quá hạn & ${res.purgedAccounts} tài khoản đến hạn (giữ lại ${res.skippedLegalHoldPosts + res.skippedLegalHoldAccounts} mục lưu giữ pháp lý)`,
      );
      loadGovernance();
      loadAnalytics(month);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setPurging(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title="Báo cáo nhân sự & Bảng điều khiển tổng hợp"
        subtitle="Tổng hợp chỉ số nhân lực, hợp đồng lao động, chấm công/OT, quỹ lương, phễu tuyển dụng, hiệu suất KPI/OKR, đào tạo và quản trị lưu trữ dữ liệu."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="month"
              aria-label="Chọn tháng báo cáo"
              value={month}
              onChange={(e) => {
                if (e.target.value) setMonth(e.target.value);
              }}
              className="qhrm-field-control"
              style={{ width: 'auto' }}
            />
            <Button
              variant="secondary"
              size="sm"
              icon={<Download size={14} aria-hidden="true" />}
              label="Xuất CSV"
              onClick={handleExportCsv}
              isDisabled={!data}
            />
            <Button
              variant="ghost"
              size="sm"
              icon={<Download size={14} aria-hidden="true" />}
              label="Xuất JSON"
              onClick={handleExportJson}
              isDisabled={!data}
            />
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={14} aria-hidden="true" />}
              label="Làm mới"
              onClick={() => {
                loadAnalytics(month);
                if (isDirector && activeTab === 'governance') loadGovernance();
              }}
            />
          </div>
        }
      />

      {isDirector ? (
        <TabList
          value={activeTab}
          onChange={(v) => setActiveTab(v as 'analytics' | 'governance')}
          size="sm"
          aria-label="Mục Báo cáo và Quản trị dữ liệu"
        >
          <Tab id="hrm-tab-analytics" value="analytics" label="Báo cáo & Chỉ số HRM" />
          <Tab
            id="hrm-tab-governance"
            value="governance"
            label={`Quản trị lưu trữ & Bảo mật (${(data?.retention.pendingAccountDeletions ?? 0) + (data?.retention.legalHoldUsersCount ?? 0)})`}
          />
        </TabList>
      ) : null}

      {activeTab === 'analytics' ? (
        loading ? (
          <WorkspaceSkeleton
            statusTitle="Đang tải báo cáo nhân sự"
            statusDescription="Vui lòng chờ trong khi hệ thống tổng hợp dữ liệu cho tháng đã chọn."
            kpiCount={4}
            tableTitle="Tổng hợp chỉ số"
            tableColumns={['Chỉ số', 'Giá trị', 'Kỳ báo cáo', 'Trạng thái']}
            rows={5}
            label="Đang tổng hợp báo cáo nhân sự"
          />
        ) : !data ? (
          <ErrorState
            title="Không tải được báo cáo nhân sự"
            description={loadError ?? 'Không thể kết nối máy chủ để tổng hợp dữ liệu HRM.'}
            onRetry={() => loadAnalytics(month)}
          />
        ) : (
          <div style={{ display: 'grid', gap: 16 }}>
            {/* Top Executive KPIs */}
            <KpiGrid
              ariaLabel="Chỉ số nhân sự cốt lõi"
              items={[
                {
                  id: 'ana-staff',
                  label: 'Nhân sự đang hoạt động',
                  value: `${data.headcount.active}/${data.headcount.total}`,
                  note: `${data.contracts.activeTotal} HĐLĐ hiệu lực · ${data.contracts.expiringSoon30Days.length} sắp hết hạn`,
                  icon: <Users size={16} strokeWidth={1.6} />,
                  tone: 'accent',
                },
                {
                  id: 'ana-payroll',
                  label: `Quỹ lương Gross (${data.month})`,
                  value: data.payroll.current
                    ? formatVnd(data.payroll.current.totalGrossVnd)
                    : 'Chưa tính',
                  note: data.payroll.current
                    ? `Net: ${formatVnd(data.payroll.current.totalNetVnd)} · ${HRM_PAYROLL_STATUS_LABELS[data.payroll.current.status]}`
                    : 'Chưa khởi tạo kỳ lương tháng này',
                  icon: <Banknote size={16} strokeWidth={1.6} />,
                  tone: 'info',
                },
                {
                  id: 'ana-recruit',
                  label: 'Tuyển dụng & Hội nhập',
                  value: `${data.recruitment.openJobs} vị trí mở`,
                  note: `${data.recruitment.totalCandidates} ứng viên · ${data.recruitment.hiredCount} đã tuyển · TB hội nhập ${data.recruitment.avgOnboardingProgressPct}%`,
                  icon: <Briefcase size={16} strokeWidth={1.6} />,
                  tone: 'info',
                },
                {
                  id: 'ana-perf',
                  label: 'Hiệu suất & Đào tạo',
                  value:
                    data.performanceAndTraining.avgFinalScore !== null
                      ? `${data.performanceAndTraining.avgFinalScore}/100`
                      : 'Chưa có điểm',
                  note: `${data.performanceAndTraining.openCourses} khóa học mở · ${data.performanceAndTraining.certificatesIssued} chứng nhận`,
                  icon: <Award size={16} strokeWidth={1.6} />,
                  tone: 'success',
                },
              ]}
            />

            {/* Row 1: Department Structure & Contract Breakdown */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16 }}>
              <Card padding={4}>
                <Heading level={2}>Cơ cấu nhân sự theo phòng ban</Heading>
                <Text as="p" size="sm" color="secondary">
                  Phân bổ {data.headcount.active} nhân sự đang hoạt động.
                </Text>
                <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
                  {data.byDepartment.length === 0 ? (
                    <EmptyState inline title="Chưa có dữ liệu phòng ban" />
                  ) : (
                    data.byDepartment.map((d) => (
                      <div key={d.departmentId ?? 'none'} style={{ display: 'grid', gap: 4 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                          <span>{d.departmentName}</span>
                          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {d.count} người ({d.pct}%)
                          </strong>
                        </div>
                        <progress
                          value={d.pct}
                          max={100}
                          aria-label={`Tỷ lệ nhân sự phòng ${d.departmentName}: ${d.pct}%`}
                          className="qhrm-progress"
                        />
                      </div>
                    ))
                  )}
                </div>
              </Card>

              <Card padding={4}>
                <Heading level={2}>Hợp đồng lao động & Cảnh báo hết hạn</Heading>
                <Text as="p" size="sm" color="secondary">
                  Phân loại HĐLĐ đang hiệu lực theo Bộ luật Lao động VN.
                </Text>
                <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                  {(Object.keys(data.contracts.byType) as HrmContractType[]).map((t) => (
                    <div
                      key={t}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 13,
                        padding: '6px 0',
                        borderBottom: '1px solid var(--color-border)',
                      }}
                    >
                      <span>{HRM_CONTRACT_TYPE_LABELS[t]}</span>
                      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {data.contracts.byType[t]} hợp đồng
                      </strong>
                    </div>
                  ))}
                </div>
                {data.contracts.expiringSoon30Days.length > 0 ? (
                  <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>Sắp hết hạn trong 30 ngày ({data.contracts.expiringSoon30Days.length})</span>
                    </div>
                    {data.contracts.expiringSoon30Days.map((c) => (
                      <div key={c.id} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <span>
                          {c.userName} ({c.contractNo})
                        </span>
                        <Badge variant="warning" label={`Hết hạn ${c.endDate}`} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <Text as="p" size="sm" color="secondary">
                    Không có hợp đồng nào sắp hết hạn trong 30 ngày tới.
                  </Text>
                )}
              </Card>
            </div>

            {/* Row 2: Attendance/OT/Leave & Recruitment Funnel */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16 }}>
              <Card padding={4}>
                <Heading level={2}>Chấm công, OT & Nghỉ phép ({data.month})</Heading>
                <div style={{ display: 'grid', gap: 8, marginTop: 12, fontSize: 13 }}>
                  <MetricRow label="Tổng lượt chấm công" value={`${data.attendanceAndLeave.presentRecords} lượt`} />
                  <MetricRow label="Lượt đi muộn" value={`${data.attendanceAndLeave.lateRecords} lượt`} />
                  <MetricRow
                    label="Giờ OT đã duyệt (thực tế / quy đổi)"
                    value={`${data.attendanceAndLeave.approvedOtHours}h / ${data.attendanceAndLeave.otWeightedHours}h`}
                  />
                  <MetricRow label="Đơn nghỉ phép chờ duyệt" value={`${data.attendanceAndLeave.pendingLeaves} đơn`} />
                  <MetricRow label="Đơn nghỉ phép đã duyệt" value={`${data.attendanceAndLeave.approvedLeaves} đơn`} />
                </div>
              </Card>

              <Card padding={4}>
                <Heading level={2}>Phễu tuyển dụng (6 vòng)</Heading>
                <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                  {(Object.keys(HRM_CANDIDATE_STAGE_LABELS) as HrmCandidateStage[]).map((st) => {
                    const count = data.recruitment.stageCounts[st] ?? 0;
                    const pct =
                      data.recruitment.totalCandidates > 0
                        ? Math.round((count / data.recruitment.totalCandidates) * 100)
                        : 0;
                    return (
                      <div key={st} style={{ display: 'grid', gap: 4 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                          <span>{HRM_CANDIDATE_STAGE_LABELS[st]}</span>
                          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {count} ({pct}%)
                          </strong>
                        </div>
                        <progress
                          value={pct}
                          max={100}
                          aria-label={`${HRM_CANDIDATE_STAGE_LABELS[st]}: ${pct}%`}
                          className="qhrm-progress"
                        />
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>

            {/* Row 3: Performance Distribution & Payroll 6-month Trend */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16 }}>
              <Card padding={4}>
                <Heading level={2}>Phân bố xếp loại hiệu suất</Heading>
                <Text as="p" size="sm" color="secondary">
                  {data.performanceAndTraining.latestCycleName
                    ? `Kỳ gần nhất: ${data.performanceAndTraining.latestCycleName} (${data.performanceAndTraining.finalizedReviews}/${data.performanceAndTraining.totalReviews} phiếu đã chốt)`
                    : 'Chưa có kỳ đánh giá hiệu suất nào.'}
                </Text>
                <div style={{ display: 'grid', gap: 8, marginTop: 12, fontSize: 13 }}>
                  {Object.entries(data.performanceAndTraining.gradeDistribution).map(
                    ([grade, count]) => (
                      <MetricRow key={grade} label={grade} value={`${count} nhân sự`} />
                    ),
                  )}
                  <MetricRow
                    label="Tổng lượt ghi danh đào tạo"
                    value={`${data.performanceAndTraining.totalEnrollments} lượt`}
                  />
                  <MetricRow
                    label="Chứng nhận đào tạo đã cấp"
                    value={`${data.performanceAndTraining.certificatesIssued} chứng nhận`}
                  />
                </div>
              </Card>

              <Card padding={4}>
                <Heading level={2}>Xu hướng quỹ lương 6 kỳ gần nhất</Heading>
                {data.payroll.history.length === 0 ? (
                  <EmptyState inline title="Chưa có kỳ lương nào được tạo" />
                ) : (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={payrollCaptionId}
                    className="qhrm-responsive-table-wrap"
                    style={{ marginTop: 12 }}
                  >
                    <table className="qhrm-data-table">
                      <caption id={payrollCaptionId} className="qsocial-sr-only">
                        Xu hướng quỹ lương 6 kỳ gần nhất
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Kỳ lương</th>
                          <th scope="col">Nhân sự</th>
                          <th scope="col">Tổng Gross</th>
                          <th scope="col">Tổng Net</th>
                          <th scope="col">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.payroll.history.map((h) => (
                          <tr key={h.month} className="qs-deferred-row">
                            <th scope="row"><strong>{h.month}</strong></th>
                            <td data-label="Nhân sự">{h.headcount}</td>
                            <td data-label="Tổng Gross">{formatVnd(h.totalGrossVnd)}</td>
                            <td data-label="Tổng Net">{formatVnd(h.totalNetVnd)}</td>
                            <td data-label="Trạng thái">
                              <Badge
                                variant={h.status === 'PAID' ? 'success' : h.status === 'FINALIZED' ? 'info' : 'warning'}
                                label={HRM_PAYROLL_STATUS_LABELS[h.status]}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          </div>
        )
      ) : (
        /* ==================== TAB 2: DATA RETENTION GOVERNANCE (DIRECTOR) ==================== */
        <div style={{ display: 'grid', gap: 16 }}>
          <KpiGrid
            ariaLabel="Thống kê lưu trữ và xóa dữ liệu"
            items={[
              {
                id: 'gov-trash',
                label: 'Bài viết trong Thùng rác (30 ngày)',
                value: gov?.trashedPostsCount ?? data?.retention.trashedPostsCount ?? 0,
                note: `${gov?.expiredTrashCount ?? data?.retention.expiredTrashCount ?? 0} mục quá hạn cần dọn`,
              },
              {
                id: 'gov-del',
                label: 'Tài khoản chờ xóa (30 ngày)',
                value:
                  gov?.users.filter((u) => u.deletionScheduledFor !== null).length ??
                  data?.retention.pendingAccountDeletions ??
                  0,
                note: 'Người dùng có thể hủy trong 30 ngày',
              },
              {
                id: 'gov-hold',
                label: 'Đang lưu giữ pháp lý',
                value:
                  gov?.users.filter((u) => u.legalHold).length ??
                  data?.retention.legalHoldUsersCount ??
                  0,
                note: 'Tạm hoãn xóa khi có khiếu nại/an ninh',
              },
              {
                id: 'gov-audit',
                label: 'Nhật ký xử lý xóa/xuất dữ liệu',
                value: gov?.recentAuditLogs.length ?? 0,
                note: 'Ghi nhận đầy đủ trong nhật ký kiểm tra',
              },
            ]}
          />

          <Card padding={4}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <Heading level={2}>Tự động dọn dữ liệu hết hạn & Cờ lưu giữ pháp lý</Heading>
                <Text as="p" size="sm" color="secondary">
                  Chính sách: Thùng rác 30 ngày · Xóa hệ thống chính tối đa 90 ngày · Chờ xóa tài khoản 30 ngày · Tự động bỏ qua tài khoản đang bật cờ lưu giữ pháp lý.
                </Text>
              </div>
              <Button
                variant="primary"
                size="sm"
                icon={<Trash2 size={14} aria-hidden="true" />}
                label={purging ? 'Đang dọn dữ liệu...' : 'Chạy dọn dữ liệu hết hạn'}
                isDisabled={purging}
                onClick={() => void handleRunPurge()}
              />
            </div>

            <div style={{ marginTop: 14 }}>
              {loadingGov || !gov ? (
                <LoadingSkeleton rows={4} label="Đang tải danh sách quản trị dữ liệu" />
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={govCaptionId}
                  className="qhrm-responsive-table-wrap"
                >
                  <table className="qhrm-data-table">
                    <caption id={govCaptionId} className="qsocial-sr-only">
                      Quản trị lưu giữ pháp lý và yêu cầu xóa tài khoản
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Nhân sự</th>
                        <th scope="col">Trạng thái tài khoản</th>
                        <th scope="col">Yêu cầu xóa (30 ngày)</th>
                        <th scope="col">Lưu giữ pháp lý</th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gov.users.map((u) => (
                        <tr key={u.id} className="qs-deferred-row">
                          <th scope="row">
                            <div style={{ fontWeight: 600 }}>{u.name}</div>
                            <Text as="span" size="sm" color="secondary">
                              {u.email}
                            </Text>
                          </th>
                          <td data-label="Trạng thái tài khoản">
                            <Badge
                              variant={u.status === 'ACTIVE' ? 'success' : 'neutral'}
                              label={USER_STATUS_LABELS[u.status] ?? u.status}
                            />
                          </td>
                          <td data-label="Yêu cầu xóa (30 ngày)">
                            {u.deletionScheduledFor ? (
                              <Badge
                                variant="warning"
                                label={`Dự kiến xóa: ${u.deletionScheduledFor.slice(0, 10)}`}
                              />
                            ) : (
                              'Không'
                            )}
                          </td>
                          <td data-label="Lưu giữ pháp lý">
                            {u.legalHold ? (
                              <Badge variant="error" label="Đang lưu giữ pháp lý" />
                            ) : (
                              <Badge variant="neutral" label="Bình thường" />
                            )}
                          </td>
                          <td data-label="Thao tác">
                            <Button
                              variant={u.legalHold ? 'secondary' : 'ghost'}
                              size="sm"
                              icon={
                                u.legalHold ? (
                                  <ShieldCheck size={13} aria-hidden="true" />
                                ) : (
                                  <ShieldAlert size={13} aria-hidden="true" />
                                )
                              }
                              label={u.legalHold ? 'Gỡ lưu giữ pháp lý' : 'Bật lưu giữ pháp lý'}
                              onClick={() => void handleToggleLegalHold(u.id, !u.legalHold)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>

          <Card padding={4}>
            <Heading level={2}>Nhật ký kiểm tra xử lý dữ liệu & xóa tài khoản</Heading>
            {!gov || gov.recentAuditLogs.length === 0 ? (
              <Text as="p" size="sm" color="secondary">
                Chưa có sự kiện xuất dữ liệu, yêu cầu xóa hoặc dọn dẹp nào.
              </Text>
            ) : (
              <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                {gov.recentAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--color-border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <strong>{AUDIT_ACTION_LABELS[log.action] ?? log.action}</strong> · Thực hiện bởi{' '}
                      <strong>{log.actorName}</strong>
                    </div>
                    <Text as="span" size="sm" color="secondary">
                      {new Date(log.createdAt).toLocaleString('vi-VN')}
                    </Text>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: 12,
        padding: '6px 0',
        borderBottom: '1px solid var(--color-border)',
      }}
    >
      <span style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</strong>
    </div>
  );
}
