'use client';

import * as React from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  MessageSquarePlus,
  Plus,
  Target,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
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
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type {
  HrmCourseStatus,
  HrmFeedbackRelationship,
  HrmGoalType,
  HrmReviewStatus,
  MeResponse,
} from '@qsystem/contracts';
import {
  DetailDrawer,
  EmptyState,
  KpiGrid,
  LoadingSkeleton,
  PageHeader,
  toast,
} from '../ui';
import { qhrmStyles } from './qhrm.styles';
import {
  addHrmGoal,
  createHrmReviewCycle,
  createHrmTrainingCourse,
  deleteHrmGoal,
  deleteHrmReviewCycle,
  deleteHrmTrainingCourse,
  enrollHrmTrainingCourse,
  HRM_COURSE_STATUS_LABELS,
  HRM_ENROLLMENT_STATUS_LABELS,
  HRM_FEEDBACK_REL_LABELS,
  HRM_REVIEW_CYCLE_STATUS_LABELS,
  HRM_REVIEW_STATUS_LABELS,
  listHrmPerformanceReviews,
  listHrmReviewCycles,
  listHrmTrainingCourses,
  submitHrmPeerFeedback,
  updateHrmGoal,
  updateHrmPerformanceReview,
  updateHrmTrainingCourse,
  updateHrmTrainingEnrollment,
  type HrmPeerTargetItem,
  type HrmPerformanceReviewItem,
  type HrmReviewCycleItem,
  type HrmTrainingCourseItem,
} from '../../lib/adapters/hrm.adapter';
import { ApiError, apiFetch } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import type { OrgUser } from './qhrm.types';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function reviewStatusVariant(status: HrmReviewStatus): BadgeVariant {
  if (status === 'FINALIZED') return 'success';
  if (status === 'MANAGER_REVIEWED' || status === 'SELF_SUBMITTED') return 'info';
  return 'neutral';
}

function gradeVariant(grade: string | null): BadgeVariant {
  if (grade === 'Xuất sắc' || grade === 'Tốt') return 'success';
  if (grade === 'Đạt yêu cầu') return 'info';
  if (grade === 'Cần cải thiện') return 'warning';
  return 'neutral';
}

function courseStatusVariant(status: HrmCourseStatus): BadgeVariant {
  if (status === 'OPEN') return 'success';
  if (status === 'IN_PROGRESS') return 'info';
  return 'neutral';
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export interface QhrmPerformanceProps {
  me: MeResponse;
  users: OrgUser[];
}

export function QhrmPerformance({ me, users }: QhrmPerformanceProps) {
  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const isDirector = me.role === 'DIRECTOR';

  const [activeTab, setActiveTab] = React.useState<'performance' | 'training'>('performance');

  // ---- Performance state ----
  const [cycles, setCycles] = React.useState<HrmReviewCycleItem[]>([]);
  const [selectedCycleId, setSelectedCycleId] = React.useState<string>('');
  const [reviews, setReviews] = React.useState<HrmPerformanceReviewItem[]>([]);
  const [peerTargets, setPeerTargets] = React.useState<HrmPeerTargetItem[]>([]);
  const [loadingPerf, setLoadingPerf] = React.useState(true);

  // Create cycle form
  const [showCycleForm, setShowCycleForm] = React.useState(false);
  const [cycleName, setCycleName] = React.useState('');
  const [cyclePeriod, setCyclePeriod] = React.useState('Q4-2026');
  const [cycleStart, setCycleStart] = React.useState(todayIso);
  const [cycleEnd, setCycleEnd] = React.useState('2026-12-31');
  const [cycleDesc, setCycleDesc] = React.useState('');
  const [submittingCycle, setSubmittingCycle] = React.useState(false);

  // 360 Peer feedback form
  const [showPeerForm, setShowPeerForm] = React.useState(false);
  const [peerReviewId, setPeerReviewId] = React.useState('');
  const [peerRel, setPeerRel] = React.useState<HrmFeedbackRelationship>('PEER');
  const [peerScore, setPeerScore] = React.useState('85');
  const [peerStrengths, setPeerStrengths] = React.useState('');
  const [peerImprove, setPeerImprove] = React.useState('');
  const [peerAnon, setPeerAnon] = React.useState(true);
  const [submittingPeer, setSubmittingPeer] = React.useState(false);

  // Review Detail Drawer
  const [detailReviewId, setDetailReviewId] = React.useState<string | null>(null);
  const [goalType, setGoalType] = React.useState<HrmGoalType>('KPI');
  const [projectOptions,setProjectOptions]=React.useState<{id:string;name:string}[]>([]);
  const [sourceProjectId,setSourceProjectId]=React.useState('');
  React.useEffect(()=>{let active=true;apiFetch<{id:string;name:string}[]>('/api/org/projects').then(r=>{if(active)setProjectOptions(r);}).catch(()=>{});return()=>{active=false;};},[]);
  const [goalTitle, setGoalTitle] = React.useState('');
  const [goalMetric, setGoalMetric] = React.useState('');
  const [goalWeight, setGoalWeight] = React.useState('25');
  const [addingGoal, setAddingGoal] = React.useState(false);

  const [selfScoreDraft, setSelfScoreDraft] = React.useState('');
  const [selfCommentDraft, setSelfCommentDraft] = React.useState('');
  const [mgrScoreDraft, setMgrScoreDraft] = React.useState('');
  const [mgrCommentDraft, setMgrCommentDraft] = React.useState('');
  const [devPlanDraft, setDevPlanDraft] = React.useState('');
  const [savingReview, setSavingReview] = React.useState(false);

  // ---- Training state ----
  const [courses, setCourses] = React.useState<HrmTrainingCourseItem[]>([]);
  const [loadingTraining, setLoadingTraining] = React.useState(true);
  const [showCourseForm, setShowCourseForm] = React.useState(false);
  const [courseTitle, setCourseTitle] = React.useState('');
  const [courseCategory, setCourseCategory] = React.useState('Chuyên môn');
  const [courseInstructor, setCourseInstructor] = React.useState('');
  const [courseFormat, setCourseFormat] = React.useState('Trực tuyến');
  const [courseHours, setCourseHours] = React.useState('4');
  const [courseStart, setCourseStart] = React.useState(todayIso);
  const [courseMaxSeats, setCourseMaxSeats] = React.useState('30');
  const [courseDesc, setCourseDesc] = React.useState('');
  const [courseMandatory, setCourseMandatory] = React.useState(false);
  const [submittingCourse, setSubmittingCourse] = React.useState(false);
  const [enrollUserByCourse, setEnrollUserByCourse] = React.useState<Record<string, string>>({});

  const reviewTableCaptionId = React.useId();

  const loadReviews = React.useCallback((cycleId?: string) => {
    void listHrmPerformanceReviews(cycleId || undefined)
      .then((res) => {
        setReviews(res.reviews);
        setPeerTargets(res.peerTargets);
        if (res.peerTargets.length > 0) {
          setPeerReviewId((prev) => prev || res.peerTargets[0].reviewId);
        }
      })
      .catch((err) => toast.error(errMsg(err)));
  }, []);

  const loadPerformanceAll = React.useCallback(() => {
    setLoadingPerf(true);
    void listHrmReviewCycles()
      .then((cycList) => {
        setCycles(cycList);
        const targetId = cycList[0]?.id || '';
        setSelectedCycleId((prev) => prev || targetId);
        return listHrmPerformanceReviews(targetId || undefined);
      })
      .then((res) => {
        setReviews(res.reviews);
        setPeerTargets(res.peerTargets);
        if (res.peerTargets.length > 0) {
          setPeerReviewId((prev) => prev || res.peerTargets[0].reviewId);
        }
      })
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoadingPerf(false));
  }, []);

  const loadTraining = React.useCallback(() => {
    setLoadingTraining(true);
    void listHrmTrainingCourses()
      .then((list) => setCourses(list))
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoadingTraining(false));
  }, []);

  React.useEffect(() => {
    loadPerformanceAll();
    loadTraining();
  }, [loadPerformanceAll, loadTraining]);

  const detailReview = React.useMemo(
    () => (detailReviewId ? (reviews.find((r) => r.id === detailReviewId) ?? null) : null),
    [detailReviewId, reviews],
  );

  React.useEffect(() => {
    if (!detailReview) return;
    setSelfScoreDraft(detailReview.selfScore !== null ? String(detailReview.selfScore) : '');
    setSelfCommentDraft(detailReview.selfComment ?? '');
    setMgrScoreDraft(detailReview.managerScore !== null ? String(detailReview.managerScore) : '');
    setMgrCommentDraft(detailReview.managerComment ?? '');
    setDevPlanDraft(detailReview.developmentPlan ?? '');
  }, [detailReview]);

  // ---- Handlers: Performance ----

  async function handleCreateCycle(event: React.FormEvent) {
    event.preventDefault();
    if (!cycleName.trim() || !cyclePeriod.trim()) {
      toast.error('Vui lòng nhập tên và mã kỳ đánh giá');
      return;
    }
    setSubmittingCycle(true);
    try {
      const created = await createHrmReviewCycle({
        name: cycleName.trim(),
        periodLabel: cyclePeriod.trim(),
        startDate: cycleStart,
        endDate: cycleEnd,
        description: cycleDesc.trim() || null,
        autoSeedEmployees: true,
      });
      setCycles((cur) => [created, ...cur]);
      setSelectedCycleId(created.id);
      setCycleName('');
      setCycleDesc('');
      setShowCycleForm(false);
      loadReviews(created.id);
      toast.success(`Đã tạo kỳ đánh giá (${created.reviewCount} phiếu nhân sự)`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingCycle(false);
    }
  }

  async function handleDeleteCycle(cycleId: string) {
    try {
      await deleteHrmReviewCycle(cycleId);
      const next = cycles.filter((c) => c.id !== cycleId);
      setCycles(next);
      const nextId = next[0]?.id ?? '';
      setSelectedCycleId(nextId);
      loadReviews(nextId);
      toast.success('Đã xóa kỳ đánh giá');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleAddGoal(event: React.FormEvent) {
    event.preventDefault();
    if (!detailReview || !goalTitle.trim() || !goalMetric.trim()) {
      toast.error('Vui lòng nhập tên mục tiêu và chỉ tiêu đo lường');
      return;
    }
    setAddingGoal(true);
    try {
      const updated = await addHrmGoal(detailReview.id, {
        type: goalType,
        title: goalTitle.trim(),
        targetMetric: goalMetric.trim(),
        sourceProjectId: sourceProjectId || undefined,
        weightPct: Math.max(1, Math.min(100, Number(goalWeight) || 25)),
      });
      setReviews((cur) => cur.map((r) => (r.id === updated.id ? updated : r)));
      setGoalTitle('');
      setGoalMetric('');
      toast.success('Đã thêm mục tiêu KPI/OKR');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setAddingGoal(false);
    }
  }

  async function handleUpdateGoalProgress(goalId: string, progressPct: number) {
    try {
      const updated = await updateHrmGoal(goalId, { progressPct });
      setReviews((cur) => cur.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeleteGoal(goalId: string) {
    try {
      const updated = await deleteHrmGoal(goalId);
      setReviews((cur) => cur.map((r) => (r.id === updated.id ? updated : r)));
      toast.success('Đã xóa mục tiêu');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleSaveSelfReview() {
    if (!detailReview) return;
    setSavingReview(true);
    try {
      const updated = await updateHrmPerformanceReview(detailReview.id, {
        selfScore: selfScoreDraft ? Number(selfScoreDraft) : null,
        selfComment: selfCommentDraft.trim() || null,
        submitSelf: true,
      });
      setReviews((cur) => cur.map((r) => (r.id === updated.id ? updated : r)));
      toast.success('Đã gửi tự đánh giá');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingReview(false);
    }
  }

  async function handleSaveManagerReview(finalize: boolean) {
    if (!detailReview) return;
    setSavingReview(true);
    try {
      const updated = await updateHrmPerformanceReview(detailReview.id, {
        managerScore: mgrScoreDraft ? Number(mgrScoreDraft) : null,
        managerComment: mgrCommentDraft.trim() || null,
        developmentPlan: devPlanDraft.trim() || null,
        finalize,
      });
      setReviews((cur) => cur.map((r) => (r.id === updated.id ? updated : r)));
      toast.success(finalize ? 'Đã chốt kết quả đánh giá' : 'Đã lưu nhận xét quản lý');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingReview(false);
    }
  }

  async function handleSubmitPeerFeedback(event: React.FormEvent) {
    event.preventDefault();
    if (!peerReviewId || !peerStrengths.trim()) {
      toast.error('Vui lòng chọn đồng nghiệp và nhập điểm mạnh nổi bật');
      return;
    }
    setSubmittingPeer(true);
    try {
      await submitHrmPeerFeedback(peerReviewId, {
        relationship: peerRel,
        score: Math.max(1, Math.min(100, Number(peerScore) || 85)),
        strengths: peerStrengths.trim(),
        improvements: peerImprove.trim() || null,
        isAnonymous: peerAnon,
      });
      setPeerStrengths('');
      setPeerImprove('');
      setShowPeerForm(false);
      loadReviews(selectedCycleId);
      toast.success('Đã gửi phản hồi 360°');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingPeer(false);
    }
  }

  // ---- Handlers: Training ----

  async function handleCreateCourse(event: React.FormEvent) {
    event.preventDefault();
    if (!courseTitle.trim() || !courseDesc.trim()) {
      toast.error('Vui lòng nhập tên khóa học và mô tả nội dung');
      return;
    }
    setSubmittingCourse(true);
    try {
      const created = await createHrmTrainingCourse({
        title: courseTitle.trim(),
        category: courseCategory.trim() || 'Chuyên môn',
        instructor: courseInstructor.trim() || null,
        format: courseFormat,
        durationHours: Math.max(0.5, Number(courseHours) || 4),
        startDate: courseStart || null,
        maxSeats: courseMaxSeats ? Number(courseMaxSeats) : null,
        description: courseDesc.trim(),
        isMandatory: courseMandatory,
      });
      setCourses((cur) => [created, ...cur]);
      setCourseTitle('');
      setCourseInstructor('');
      setCourseDesc('');
      setCourseMandatory(false);
      setShowCourseForm(false);
      toast.success(`Đã tạo khóa đào tạo ${created.code}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingCourse(false);
    }
  }

  async function handleEnroll(courseId: string, userId?: string) {
    try {
      const updated = await enrollHrmTrainingCourse(courseId, userId);
      setCourses((cur) => cur.map((c) => (c.id === courseId ? updated : c)));
      toast.success('Đã ghi danh vào khóa học');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleUpdateProgress(enrollmentId: string, progressPct: number) {
    try {
      const updated = await updateHrmTrainingEnrollment(enrollmentId, { progressPct });
      setCourses((cur) => cur.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(
        progressPct >= 100
          ? 'Hoàn thành khóa học và đã cấp mã chứng nhận'
          : `Đã cập nhật tiến độ ${progressPct}%`,
      );
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleChangeCourseStatus(courseId: string, status: HrmCourseStatus) {
    try {
      const updated = await updateHrmTrainingCourse(courseId, { status });
      setCourses((cur) => cur.map((c) => (c.id === courseId ? updated : c)));
      toast.success(`Đã cập nhật trạng thái: ${HRM_COURSE_STATUS_LABELS[status]}`);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeleteCourse(courseId: string) {
    try {
      await deleteHrmTrainingCourse(courseId);
      setCourses((cur) => cur.filter((c) => c.id !== courseId));
      toast.success('Đã xóa khóa đào tạo');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // ---- Stats ----
  const activeCyclesCount = cycles.filter((c) => c.status === 'ACTIVE').length;
  const finalizedReviewsCount = reviews.filter((r) => r.status === 'FINALIZED').length;
  const scoredReviews = reviews.filter((r) => r.finalScore !== null);
  const avgScore =
    scoredReviews.length > 0
      ? Math.round(
          (scoredReviews.reduce((acc, r) => acc + (r.finalScore ?? 0), 0) / scoredReviews.length) *
            10,
        ) / 10
      : null;
  const submittedPeersCount = peerTargets.filter((t) => t.alreadySubmitted).length;

  const openCoursesCount = courses.filter(
    (c) => c.status === 'OPEN' || c.status === 'IN_PROGRESS',
  ).length;
  const totalEnrollments = courses.reduce((s, c) => s + c.enrolledCount, 0);
  const totalCerts = courses.reduce((s, c) => s + c.completedCount, 0);
  const mandatoryCoursesCount = courses.filter((c) => c.isMandatory).length;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title="Hiệu suất & Đào tạo nội bộ"
        subtitle="Đánh giá hiệu suất theo mục tiêu KPI/OKR, phản hồi 360° đồng nghiệp (ẩn danh) và quản lý khóa đào tạo, tiến độ học tập & chứng nhận nội bộ."
      />

      <TabList
        value={activeTab}
        onChange={(v) => setActiveTab(v as 'performance' | 'training')}
        size="sm"
        aria-label="Mục Hiệu suất và Đào tạo"
      >
        <Tab
          id="hrm-tab-performance"
          value="performance"
          label={`Đánh giá hiệu suất KPI/OKR & 360° (${reviews.length})`}
        />
        <Tab
          id="hrm-tab-training"
          value="training"
          label={`Đào tạo nội bộ (${courses.length} khóa)`}
        />
      </TabList>

      {activeTab === 'performance' ? (
        <div style={{ display: 'grid', gap: 16 }}>
          <KpiGrid
            ariaLabel="Tổng quan đánh giá hiệu suất"
            items={[
              {
                id: 'perf-cycles',
                label: 'Kỳ đánh giá đang mở',
                value: activeCyclesCount,
                note: `Tổng ${cycles.length} kỳ đánh giá`,
              },
              {
                id: 'perf-done',
                label: 'Phiếu đã chốt kết quả',
                value: `${finalizedReviewsCount}/${reviews.length}`,
                note: 'Trong kỳ đang chọn',
              },
              {
                id: 'perf-avg',
                label: 'Điểm tổng hợp TB',
                value: avgScore !== null ? `${avgScore}/100` : '—',
                note: '80% Quản lý + 20% 360°',
              },
              {
                id: 'perf-360',
                label: 'Đánh giá 360° đã gửi',
                value: `${submittedPeersCount}/${peerTargets.length}`,
                note: 'Góp ý đồng nghiệp',
              },
            ]}
          />

          {/* Cycle Selector & Creation */}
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
              <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                <Heading level={2}>Kỳ đánh giá</Heading>
                {cycles.length > 0 ? (
                  <Selector
                    label="Chọn kỳ đánh giá"
                    isLabelHidden
                    size="sm"
                    value={selectedCycleId}
                    options={cycles.map((c) => ({
                      value: c.id,
                      label: `${c.periodLabel} · ${c.name} (${HRM_REVIEW_CYCLE_STATUS_LABELS[c.status]})`,
                    }))}
                    onChange={(val) => {
                      setSelectedCycleId(val);
                      loadReviews(val);
                    }}
                  />
                ) : null}
                {isDirector && selectedCycleId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 size={13} aria-hidden="true" />}
                    label="Xóa kỳ này"
                    onClick={() => void handleDeleteCycle(selectedCycleId)}
                  />
                ) : null}
              </div>

              <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                {peerTargets.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<MessageSquarePlus size={14} aria-hidden="true" />}
                    label={showPeerForm ? 'Đóng 360°' : 'Gửi đánh giá 360°'}
                    onClick={() => setShowPeerForm((v) => !v)}
                  />
                ) : null}
                {canManage ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={<Plus size={14} aria-hidden="true" />}
                    label={showCycleForm ? 'Đóng' : 'Tạo kỳ đánh giá'}
                    onClick={() => setShowCycleForm((v) => !v)}
                  />
                ) : null}
              </div>
            </div>

            {showCycleForm && canManage ? (
              <form
                onSubmit={(e) => void handleCreateCycle(e)}
                {...stylex.props(qhrmStyles.stackSm, qhrmStyles.sectionMarginTopMd)}
              >
                <div {...stylex.props(qhrmStyles.responsiveFormGrid)}>
                  <TextInput
                    label="Tên kỳ đánh giá *"
                    value={cycleName}
                    onChange={setCycleName}
                    placeholder="VD: Đánh giá hiệu suất Q4/2026"
                  />
                  <TextInput
                    label="Mã kỳ *"
                    value={cyclePeriod}
                    onChange={setCyclePeriod}
                    placeholder="Q4-2026"
                  />
                  <label {...stylex.props(qhrmStyles.stackXs)}>
                    <Text as="span" size="sm" weight="medium">Từ ngày *</Text>
                    <input
                      type="date"
                      value={cycleStart}
                      onChange={(e) => setCycleStart(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                  <label {...stylex.props(qhrmStyles.stackXs)}>
                    <Text as="span" size="sm" weight="medium">Đến ngày *</Text>
                    <input
                      type="date"
                      value={cycleEnd}
                      onChange={(e) => setCycleEnd(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                </div>
                <TextInput
                  label="Mô tả / Hướng dẫn đánh giá"
                  value={cycleDesc}
                  onChange={setCycleDesc}
                  placeholder="Tự động khởi tạo phiếu KPI/OKR cho toàn bộ nhân sự đang hoạt động"
                />
                <div {...stylex.props(qhrmStyles.rowEndWrap)}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    label="Hủy"
                    onClick={() => setShowCycleForm(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    icon={<Target size={14} aria-hidden="true" />}
                    label={submittingCycle ? 'Đang khởi tạo...' : 'Khởi tạo kỳ đánh giá'}
                    isDisabled={submittingCycle}
                  />
                </div>
              </form>
            ) : null}

            {showPeerForm && peerTargets.length > 0 ? (
              <form
                onSubmit={(e) => void handleSubmitPeerFeedback(e)}
                {...stylex.props(qhrmStyles.stackSm, qhrmStyles.sectionMarginTopMd)}
              >
                <Heading level={3}>Góp ý 360° cho đồng nghiệp</Heading>
                <div {...stylex.props(qhrmStyles.responsiveFormGrid)}>
                  <Selector
                    label="Đồng nghiệp được đánh giá *"
                    size="sm"
                    width="100%"
                    value={peerReviewId}
                    options={peerTargets.map((t) => ({
                      value: t.reviewId,
                      label: `${t.userName}${t.departmentName ? ` (${t.departmentName})` : ''}${t.alreadySubmitted ? ' · Đã gửi' : ''}`,
                    }))}
                    onChange={(val) => setPeerReviewId(val)}
                  />
                  <Selector
                    label="Mối quan hệ phối hợp"
                    size="sm"
                    width="100%"
                    value={peerRel}
                    options={(Object.keys(HRM_FEEDBACK_REL_LABELS) as HrmFeedbackRelationship[]).map(
                      (rel) => ({
                        value: rel,
                        label: HRM_FEEDBACK_REL_LABELS[rel],
                      }),
                    )}
                    onChange={(val) => setPeerRel(val as HrmFeedbackRelationship)}
                  />
                  <TextInput
                    label="Điểm đánh giá (1–100) *"
                    value={peerScore}
                    onChange={setPeerScore}
                  />
                </div>
                <TextInput
                  label="Điểm mạnh nổi bật *"
                  value={peerStrengths}
                  onChange={setPeerStrengths}
                  placeholder="Phối hợp chủ động, hoàn thành cam kết đúng hạn..."
                />
                <TextInput
                  label="Gợi ý phát triển"
                  value={peerImprove}
                  onChange={setPeerImprove}
                  placeholder="Có thể chia sẻ tài liệu sớm hơn..."
                />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={peerAnon}
                      onChange={(e) => setPeerAnon(e.target.checked)}
                    />
                    <span>Ẩn danh với nhân sự được đánh giá</span>
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Hủy"
                      onClick={() => setShowPeerForm(false)}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      label={submittingPeer ? 'Đang gửi...' : 'Gửi phản hồi 360°'}
                      isDisabled={submittingPeer}
                    />
                  </div>
                </div>
              </form>
            ) : null}
          </Card>

          {/* Performance Reviews Table */}
          <Card padding={0}>
            {loadingPerf ? (
              <div style={{ padding: 20 }}>
                <LoadingSkeleton rows={4} label="Đang tải phiếu đánh giá hiệu suất" />
              </div>
            ) : reviews.length === 0 ? (
              <EmptyState
                inline
                title="Chưa có phiếu đánh giá hiệu suất nào"
                description={
                  canManage
                    ? 'Nhấn "Tạo kỳ đánh giá" để mở kỳ KPI/OKR & 360° mới cho nhân sự.'
                    : 'Hiện chưa có kỳ đánh giá nào được phân công cho bạn.'
                }
              />
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Bảng phiếu đánh giá hiệu suất KPI/OKR và 360 độ"
                {...stylex.props(qhrmStyles.tableScroll)}
              >
                <Table density="balanced" dividers="rows" aria-label="Bảng phiếu đánh giá hiệu suất KPI/OKR và 360 độ">
                  <TableHeader>
                    <TableRow isHeaderRow>
                      <TableHeaderCell>Nhân sự</TableHeaderCell>
                      <TableHeaderCell>Mục tiêu KPI/OKR</TableHeaderCell>
                      <TableHeaderCell>Tự đánh giá</TableHeaderCell>
                      <TableHeaderCell>Quản lý chấm</TableHeaderCell>
                      <TableHeaderCell>Điểm 360°</TableHeaderCell>
                      <TableHeaderCell>Tổng kết &amp; Xếp loại</TableHeaderCell>
                      <TableHeaderCell>Trạng thái</TableHeaderCell>
                      <TableHeaderCell aria-label="Thao tác" xstyle={qhrmStyles.alignRightCell}>
                        Thao tác
                      </TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reviews.map((rev) => (
                      <TableRow key={rev.id}>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text size="sm" weight="semibold">{rev.userName}</Text>
                            <Text type="supporting" color="secondary">
                              {[rev.departmentName, rev.reviewerName ? `QL: ${rev.reviewerName}` : null]
                                .filter(Boolean)
                                .join(' · ') || rev.userEmail}
                            </Text>
                          </VStack>
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.nowrapCell}>
                          <Text size="sm" hasTabularNumbers>{rev.goals.length} mục tiêu</Text>
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.nowrapCell}>
                          <Text size="sm" hasTabularNumbers>
                            {rev.selfScore !== null ? `${rev.selfScore}/100` : '—'}
                          </Text>
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.nowrapCell}>
                          <Text size="sm" hasTabularNumbers>
                            {rev.managerScore !== null ? `${rev.managerScore}/100` : '—'}
                          </Text>
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.nowrapCell}>
                          <Text size="sm" hasTabularNumbers>
                            {rev.peerAvgScore !== null
                              ? `${rev.peerAvgScore}/100 (${rev.peerFeedbacks.length})`
                              : `${rev.peerFeedbacks.length} góp ý`}
                          </Text>
                        </TableCell>
                        <TableCell>
                          {rev.finalScore !== null ? (
                            <HStack align="center" gap={1.5}>
                              <Text size="sm" weight="semibold" hasTabularNumbers>{rev.finalScore}</Text>
                              {rev.ratingGrade ? (
                                <Badge variant={gradeVariant(rev.ratingGrade)} label={rev.ratingGrade} />
                              ) : null}
                            </HStack>
                          ) : (
                            <Text size="sm" color="secondary">—</Text>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={reviewStatusVariant(rev.status)}
                            label={HRM_REVIEW_STATUS_LABELS[rev.status]}
                          />
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.alignRightCell}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            icon={<Award size={14} aria-hidden="true" />}
                            label="KPI/OKR & Chấm"
                            onClick={() => setDetailReviewId(rev.id)}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </div>
      ) : (
        /* ==================== TAB 2: INTERNAL TRAINING (LMS) ==================== */
        <div style={{ display: 'grid', gap: 16 }}>
          <KpiGrid
            ariaLabel="Thống kê đào tạo nội bộ"
            items={[
              {
                id: 'tr-open',
                label: 'Khóa học đang mở',
                value: openCoursesCount,
                note: `Tổng ${courses.length} khóa đào tạo`,
              },
              {
                id: 'tr-enrolled',
                label: 'Tổng lượt ghi danh',
                value: totalEnrollments,
                note: 'Nhân sự tham gia học',
              },
              {
                id: 'tr-certs',
                label: 'Chứng nhận đã cấp',
                value: totalCerts,
                note: 'Hoàn thành 100% khóa học',
              },
              {
                id: 'tr-mandatory',
                label: 'Khóa bắt buộc',
                value: mandatoryCoursesCount,
                note: 'Tuân thủ / An toàn / Hội nhập',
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
                <Heading level={2}>Chương trình đào tạo nội bộ</Heading>
                <Text as="p" size="sm" color="secondary">
                  Đăng ký khóa học chuyên môn, kỹ năng mềm hoặc an toàn lao động và tự động cấp mã chứng nhận khi hoàn thành 100%.
                </Text>
              </div>
              {canManage ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={14} aria-hidden="true" />}
                  label={showCourseForm ? 'Đóng' : 'Tạo khóa đào tạo'}
                  onClick={() => setShowCourseForm((v) => !v)}
                />
              ) : null}
            </div>

            {showCourseForm && canManage ? (
              <form
                onSubmit={(e) => void handleCreateCourse(e)}
                style={{
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: '1px solid var(--color-border)',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <div {...stylex.props(qhrmStyles.responsiveFormGrid)}>
                  <TextInput
                    label="Tên khóa đào tạo *"
                    value={courseTitle}
                    onChange={setCourseTitle}
                    placeholder="VD: An toàn thông tin & Bảo mật dữ liệu nhân sự"
                  />
                  <Selector
                    label="Danh mục"
                    size="sm"
                    width="100%"
                    value={courseCategory}
                    options={[
                      { value: 'Chuyên môn', label: 'Chuyên môn' },
                      { value: 'Kỹ năng mềm', label: 'Kỹ năng mềm' },
                      { value: 'An toàn lao động', label: 'An toàn lao động' },
                      { value: 'Hội nhập', label: 'Hội nhập' },
                      { value: 'Lãnh đạo', label: 'Lãnh đạo' },
                    ]}
                    onChange={(val) => setCourseCategory(val)}
                  />
                  <Selector
                    label="Hình thức"
                    size="sm"
                    width="100%"
                    value={courseFormat}
                    options={[
                      { value: 'Trực tuyến', label: 'Trực tuyến' },
                      { value: 'Trực tiếp', label: 'Trực tiếp' },
                      { value: 'Kết hợp', label: 'Kết hợp' },
                    ]}
                    onChange={(val) => setCourseFormat(val)}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: 10 }}>
                  <TextInput
                    label="Giảng viên / Đơn vị"
                    value={courseInstructor}
                    onChange={setCourseInstructor}
                    placeholder="Phòng Công nghệ / Giảng viên nội bộ"
                  />
                  <TextInput
                    label="Thời lượng (giờ)"
                    value={courseHours}
                    onChange={setCourseHours}
                  />
                  <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                    <span>Ngày khai giảng</span>
                    <input
                      type="date"
                      value={courseStart}
                      onChange={(e) => setCourseStart(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                  <TextInput
                    label="Số chỗ tối đa"
                    value={courseMaxSeats}
                    onChange={setCourseMaxSeats}
                  />
                </div>

                <TextInput
                  label="Mô tả nội dung khóa học *"
                  value={courseDesc}
                  onChange={setCourseDesc}
                  placeholder="Mục tiêu đào tạo, kiến thức đạt được sau khóa học..."
                />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={courseMandatory}
                      onChange={(e) => setCourseMandatory(e.target.checked)}
                    />
                    <span>Khóa đào tạo bắt buộc toàn công ty</span>
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Hủy"
                      onClick={() => setShowCourseForm(false)}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      icon={<GraduationCap size={14} aria-hidden="true" />}
                      label={submittingCourse ? 'Đang tạo...' : 'Tạo khóa đào tạo'}
                      isDisabled={submittingCourse}
                    />
                  </div>
                </div>
              </form>
            ) : null}
          </Card>

          {loadingTraining ? (
            <Card padding={4}>
              <LoadingSkeleton rows={4} label="Đang tải danh sách khóa đào tạo" />
            </Card>
          ) : courses.length === 0 ? (
            <EmptyState
              title="Chưa có khóa đào tạo nội bộ nào"
              description="Tạo khóa học mới để nhân sự tự ghi danh, theo dõi tiến độ học tập và nhận chứng nhận."
            />
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              {courses.map((course) => {
                const formatLabel =
                  course.format === 'Online'
                    ? 'Trực tuyến'
                    : course.format === 'Offline'
                      ? 'Trực tiếp'
                      : course.format === 'Hybrid'
                        ? 'Kết hợp'
                        : course.format;
                return (
                <Card key={course.id} padding={4}>
                  <div style={{ display: 'grid', gap: 12 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <Badge
                            variant={courseStatusVariant(course.status)}
                            label={HRM_COURSE_STATUS_LABELS[course.status]}
                          />
                          {course.isMandatory ? <Badge variant="warning" label="Bắt buộc" /> : null}
                          <Text as="span" size="sm" color="secondary">
                            {course.code}
                          </Text>
                          <Heading level={3}>{course.title}</Heading>
                        </div>
                        <Text as="p" size="sm" color="secondary">
                          {[
                            course.category,
                            formatLabel,
                            `${course.durationHours} giờ`,
                            course.instructor ? `GV: ${course.instructor}` : null,
                            course.startDate ? `Khai giảng: ${course.startDate}` : null,
                            `Ghi danh: ${course.enrolledCount}${course.maxSeats ? `/${course.maxSeats}` : ''}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </div>

                      <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                        {!course.myEnrollment && course.status !== 'ARCHIVED' ? (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            icon={<BookOpen size={14} aria-hidden="true" />}
                            label="Đăng ký học"
                            onClick={() => void handleEnroll(course.id)}
                          />
                        ) : null}
                        {canManage ? (
                          <Selector
                            label={`Trạng thái khóa ${course.title}`}
                            isLabelHidden
                            size="sm"
                            value={course.status}
                            options={[
                              { value: 'OPEN', label: 'Đang mở đăng ký' },
                              { value: 'IN_PROGRESS', label: 'Đang diễn ra' },
                              { value: 'COMPLETED', label: 'Đã kết thúc' },
                              { value: 'ARCHIVED', label: 'Lưu trữ' },
                            ]}
                            onChange={(val) =>
                              void handleChangeCourseStatus(course.id, val as HrmCourseStatus)
                            }
                          />
                        ) : null}
                        {isDirector ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 size={13} aria-hidden="true" />}
                            label="Xóa"
                            onClick={() => void handleDeleteCourse(course.id)}
                          />
                        ) : null}
                      </div>
                    </div>

                    <Text as="p" size="sm" color="secondary">
                      {course.description}
                    </Text>

                    {canManage && users.length > 0 ? (
                      <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                        <Selector
                          label={`Ghi danh nhân sự vào ${course.title}`}
                          isLabelHidden
                          size="sm"
                          value={enrollUserByCourse[course.id] ?? users[0]?.id ?? ''}
                          options={users.map((u) => ({
                            value: u.id,
                            label: `${u.name} (${u.email})`,
                          }))}
                          onChange={(val) =>
                            setEnrollUserByCourse((cur) => ({
                              ...cur,
                              [course.id]: val,
                            }))
                          }
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          icon={<UserPlus size={13} aria-hidden="true" />}
                          label="Ghi danh nhân sự"
                          onClick={() =>
                            void handleEnroll(
                              course.id,
                              enrollUserByCourse[course.id] ?? users[0]?.id,
                            )
                          }
                        />
                      </div>
                    ) : null}

                    {course.enrollments.length > 0 ? (
                      <div style={{ display: 'grid', gap: 8 }}>
                        {course.enrollments.map((en) => (
                          <div
                            key={en.id}
                            style={{
                              padding: '10px 12px',
                              borderRadius: 8,
                              border: '1px solid var(--color-border)',
                              display: 'grid',
                              gap: 6,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 10,
                                flexWrap: 'wrap',
                              }}
                            >
                              <div>
                                <strong>{en.userName}</strong>{' '}
                                <Badge
                                  variant={en.status === 'COMPLETED' ? 'success' : 'info'}
                                  label={HRM_ENROLLMENT_STATUS_LABELS[en.status]}
                                />{' '}
                                {en.certificateNo ? (
                                  <Badge variant="success" label={`Chứng nhận: ${en.certificateNo}`} />
                                ) : null}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                {en.progressPct < 100 ? (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      label="50%"
                                      onClick={() => void handleUpdateProgress(en.id, 50)}
                                    />
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      icon={<CheckCircle2 size={13} aria-hidden="true" />}
                                      label="Hoàn thành 100%"
                                      onClick={() => void handleUpdateProgress(en.id, 100)}
                                    />
                                  </>
                                ) : (
                                  <Text as="span" size="sm" color="secondary">
                                    100% hoàn thành
                                  </Text>
                                )}
                              </div>
                            </div>
                            <progress
                              value={en.progressPct}
                              max={100}
                              aria-label={`Tiến độ học của ${en.userName}`}
                              className="qhrm-progress"
                            />
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Performance Review Detail Drawer (KPI/OKR + Self/Manager Eval + 360 Feedback) */}
      <DetailDrawer
        open={Boolean(detailReview)}
        onOpenChange={(open) => {
          if (!open) setDetailReviewId(null);
        }}
        title={detailReview ? `Đánh giá hiệu suất · ${detailReview.userName}` : 'Đánh giá hiệu suất'}
        subtitle={
          detailReview
            ? `${detailReview.cyclePeriod} · ${detailReview.cycleName} · ${HRM_REVIEW_STATUS_LABELS[detailReview.status]}`
            : undefined
        }
      >
        {detailReview ? (
          <div style={{ display: 'grid', gap: 16 }}>
            {/* Summary Banner */}
            <section className="qhrm-drawer-section">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <Text as="p" size="sm" color="secondary">
                    Điểm tổng kết (80% Quản lý + 20% 360°)
                  </Text>
                  <Heading level={2}>
                    {detailReview.finalScore !== null ? `${detailReview.finalScore}/100` : 'Chưa chốt'}
                  </Heading>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {detailReview.ratingGrade ? (
                    <Badge
                      variant={gradeVariant(detailReview.ratingGrade)}
                      label={detailReview.ratingGrade}
                    />
                  ) : null}
                  <Badge
                    variant={reviewStatusVariant(detailReview.status)}
                    label={HRM_REVIEW_STATUS_LABELS[detailReview.status]}
                  />
                </div>
              </div>
            </section>

            {/* 1. KPI / OKR Goals */}
            <section className="qhrm-drawer-section">
              <Heading level={3}>1. Mục tiêu KPI / OKR ({detailReview.goals.length})</Heading>
              <div style={{ display: 'grid', gap: 8 }}>
                {detailReview.goals.length === 0 ? (
                  <Text as="p" size="sm" color="secondary">
                    Chưa có mục tiêu KPI/OKR nào cho phiếu đánh giá này.
                  </Text>
                ) : (
                  detailReview.goals.map((g) => (
                    <div
                      key={g.id}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        border: '1px solid var(--color-border)',
                        display: 'grid',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Badge variant={g.type === 'OKR' ? 'info' : 'neutral'} label={g.type} />
                          <strong>{g.title}</strong>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Badge variant="neutral" label={`Trọng số ${g.weightPct}%`} />
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 size={12} aria-hidden="true" />}
                            label="Xóa"
                            onClick={() => void handleDeleteGoal(g.id)}
                          />
                        </div>
                      </div>
                      <Text as="p" size="sm" color="secondary">
                        Chỉ tiêu: {g.targetMetric}
                      </Text>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <progress
                          value={g.progressPct}
                          max={100}
                          aria-label={`Tiến độ mục tiêu ${g.title}`}
                          className="qhrm-progress"
                          style={{ flex: 1 }}
                        />
                        <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                          {g.progressPct}%
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          label={g.sourceProjectId ? 'Tự động từ QTask' : '100%'}
                          isDisabled={Boolean(g.sourceProjectId)}
                          onClick={() => void handleUpdateGoalProgress(g.id, 100)}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>

              {detailReview.status !== 'FINALIZED' || isDirector ? (
                <form
                  onSubmit={(e) => void handleAddGoal(e)}
                  style={{
                    marginTop: 4,
                    paddingTop: 12,
                    borderTop: '1px solid var(--color-border)',
                    display: 'grid',
                    gap: 8,
                  }}
                >
                  <div {...stylex.props(qhrmStyles.responsiveFormGrid)}>
                    <Selector
                      label="Loại"
                      size="sm"
                      width="100%"
                      value={goalType}
                      options={[
                        { value: 'KPI', label: 'KPI' },
                        { value: 'OKR', label: 'OKR' },
                      ]}
                      onChange={(val) => setGoalType(val as HrmGoalType)}
                    />
                    <TextInput
                      label="Tên mục tiêu *"
                      value={goalTitle}
                      onChange={setGoalTitle}
                      placeholder="VD: Đảm bảo SLA hệ thống 99.9%"
                    />
                    <TextInput
                      label="Trọng số (%)"
                      value={goalWeight}
                      onChange={setGoalWeight}
                    />
                  </div>
                  <Selector label="Nguồn tiến độ" value={sourceProjectId || '__manual__'} onChange={v=>setSourceProjectId(v==='__manual__'?'':v)} options={[{value:'__manual__',label:'Cập nhật thủ công'},...projectOptions.map(p=>({value:p.id,label:p.name}))]}/>
                  <TextInput
                    label="Chỉ tiêu đo lường *"
                    value={goalMetric}
                    onChange={setGoalMetric}
                    placeholder="VD: < 2 sự cố nghiêm trọng / quý"
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      type="submit"
                      variant="secondary"
                      size="sm"
                      icon={<Plus size={14} aria-hidden="true" />}
                      label={addingGoal ? 'Đang thêm...' : 'Thêm mục tiêu'}
                      isDisabled={addingGoal}
                    />
                  </div>
                </form>
              ) : null}
            </section>

            {/* 2. Self Evaluation */}
            <section className="qhrm-drawer-section">
              <Heading level={3}>2. Nhân sự tự đánh giá</Heading>
              <div style={{ display: 'grid', gap: 8 }}>
                <TextInput
                  label="Điểm tự đánh giá (0–100)"
                  value={selfScoreDraft}
                  onChange={setSelfScoreDraft}
                  isDisabled={detailReview.userId !== me.id && !canManage}
                />
                <TextInput
                  label="Tự nhận xét kết quả đạt được"
                  value={selfCommentDraft}
                  onChange={setSelfCommentDraft}
                  isDisabled={detailReview.userId !== me.id && !canManage}
                />
                {detailReview.userId === me.id || canManage ? (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      label={savingReview ? 'Đang lưu...' : 'Gửi tự đánh giá'}
                      isDisabled={savingReview}
                      onClick={() => void handleSaveSelfReview()}
                    />
                  </div>
                ) : null}
              </div>
            </section>

            {/* 3. Manager Evaluation */}
            <section className="qhrm-drawer-section">
              <Heading level={3}>3. Đánh giá của Quản lý & Kế hoạch phát triển</Heading>
              <div style={{ display: 'grid', gap: 8 }}>
                <TextInput
                  label="Điểm Quản lý đánh giá (0–100)"
                  value={mgrScoreDraft}
                  onChange={setMgrScoreDraft}
                  isDisabled={!canManage}
                />
                <TextInput
                  label="Nhận xét của Quản lý"
                  value={mgrCommentDraft}
                  onChange={setMgrCommentDraft}
                  isDisabled={!canManage}
                />
                <TextInput
                  label="Kế hoạch phát triển / Đào tạo đề xuất"
                  value={devPlanDraft}
                  onChange={setDevPlanDraft}
                  isDisabled={!canManage}
                />
                {canManage ? (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      label="Lưu nháp QL"
                      isDisabled={savingReview}
                      onClick={() => void handleSaveManagerReview(false)}
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<CheckCircle2 size={14} aria-hidden="true" />}
                      label="Chốt kết quả"
                      isDisabled={savingReview}
                      onClick={() => void handleSaveManagerReview(true)}
                    />
                  </div>
                ) : null}
              </div>
            </section>

            {/* 4. 360 Feedback Received */}
            <section className="qhrm-drawer-section">
              <Heading level={3}>
                4. Phản hồi 360° đồng nghiệp ({detailReview.peerFeedbacks.length})
              </Heading>
              {detailReview.peerFeedbacks.length === 0 ? (
                <Text as="p" size="sm" color="secondary">
                  Chưa có phản hồi 360° nào trong kỳ này.
                </Text>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {detailReview.peerFeedbacks.map((fb) => (
                    <div
                      key={fb.id}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        border: '1px solid var(--color-border)',
                        fontSize: 13,
                        display: 'grid',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong>
                          {fb.fromUserName} · {HRM_FEEDBACK_REL_LABELS[fb.relationship]}
                        </strong>
                        <Badge variant="info" label={`${fb.score}/100`} />
                      </div>
                      <div>Điểm mạnh: {fb.strengths}</div>
                      {fb.improvements ? <div>Cần cải thiện: {fb.improvements}</div> : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </DetailDrawer>
    </div>
  );
}
