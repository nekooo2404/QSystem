'use client';

import * as React from 'react';
import {
  Briefcase,
  CalendarPlus,
  Check,
  CheckSquare,
  Plus,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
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
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type {
  HrmCandidateStage,
  HrmContractType,
  HrmJobStatus,
  HrmLifecycleStatus,
  HrmLifecycleType,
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
  addHrmOnboardingTask,
  createHrmCandidate,
  createHrmInterview,
  createHrmJob,
  createHrmOnboardingPlan,
  deleteHrmCandidate,
  deleteHrmJob,
  deleteHrmOnboardingPlan,
  deleteHrmOnboardingTask,
  formatVnd,
  HRM_CANDIDATE_STAGE_LABELS,
  HRM_CONTRACT_TYPE_LABELS,
  HRM_INTERVIEW_STATUS_LABELS,
  HRM_JOB_STATUS_LABELS,
  HRM_LIFECYCLE_STATUS_LABELS,
  HRM_LIFECYCLE_TYPE_LABELS,
  HRM_ONBOARDING_CATEGORY_LABELS,
  listHrmCandidates,
  listHrmJobs,
  listHrmOnboardingPlans,
  toggleHrmOnboardingTask,
  updateHrmCandidate,
  updateHrmInterview,
  updateHrmJob,
  type HrmCandidateItem,
  type HrmJobPostingItem,
  type HrmOnboardingPlanItem,
} from '../../lib/adapters/hrm.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import type { Department, OrgUser } from './qhrm.types';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function jobStatusVariant(status: HrmJobStatus): BadgeVariant {
  if (status === 'OPEN') return 'success';
  if (status === 'PAUSED') return 'warning';
  return 'neutral';
}

function stageVariant(stage: HrmCandidateStage): BadgeVariant {
  if (stage === 'HIRED') return 'success';
  if (stage === 'OFFER' || stage === 'INTERVIEW') return 'info';
  if (stage === 'REJECTED') return 'error';
  return 'neutral';
}

function lifecycleStatusVariant(status: HrmLifecycleStatus): BadgeVariant {
  if (status === 'COMPLETED') return 'success';
  if (status === 'CANCELLED') return 'error';
  return 'info';
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export interface QhrmRecruitmentProps {
  me: MeResponse;
  users: OrgUser[];
  departments: Department[];
}

export function QhrmRecruitment({ me, users, departments }: QhrmRecruitmentProps) {
  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const isDirector = me.role === 'DIRECTOR';

  const [activeTab, setActiveTab] = React.useState<'recruitment' | 'onboarding'>('recruitment');

  // ---- Recruitment state ----
  const [jobs, setJobs] = React.useState<HrmJobPostingItem[]>([]);
  const [candidates, setCandidates] = React.useState<HrmCandidateItem[]>([]);
  const [loadingRecruit, setLoadingRecruit] = React.useState(true);
  const [selectedJobId, setSelectedJobId] = React.useState<string>('');
  const [selectedStage, setSelectedStage] = React.useState<string>('');

  // Create Job form
  const [showJobForm, setShowJobForm] = React.useState(false);
  const [jobTitle, setJobTitle] = React.useState('');
  const [jobDeptId, setJobDeptId] = React.useState('');
  const [jobType, setJobType] = React.useState<HrmContractType>('FIXED_TERM');
  const [jobHeadcount, setJobHeadcount] = React.useState('1');
  const [jobSalaryMin, setJobSalaryMin] = React.useState('15000000');
  const [jobSalaryMax, setJobSalaryMax] = React.useState('25000000');
  const [jobLocation, setJobLocation] = React.useState('Hà Nội / TP.HCM');
  const [jobDeadline, setJobDeadline] = React.useState('');
  const [jobDesc, setJobDesc] = React.useState('');
  const [jobReq, setJobReq] = React.useState('');
  const [submittingJob, setSubmittingJob] = React.useState(false);

  // Create Candidate form
  const [showCandForm, setShowCandForm] = React.useState(false);
  const [candJobId, setCandJobId] = React.useState('');
  const [candName, setCandName] = React.useState('');
  const [candEmail, setCandEmail] = React.useState('');
  const [candPhone, setCandPhone] = React.useState('');
  const [candSource, setCandSource] = React.useState('TopCV');
  const [candSalary, setCandSalary] = React.useState('');
  const [candNotes, setCandNotes] = React.useState('');
  const [submittingCand, setSubmittingCand] = React.useState(false);

  // Candidate Detail Drawer + Interview scheduling
  const [detailCandId, setDetailCandId] = React.useState<string | null>(null);
  const [ivInterviewerId, setIvInterviewerId] = React.useState(me.id);
  const [ivRoundName, setIvRoundName] = React.useState('Vòng 1 - Phỏng vấn chuyên môn');
  const [ivDateTime, setIvDateTime] = React.useState('');
  const [ivLocation, setIvLocation] = React.useState('Phòng họp tầng 3 / Google Meet');
  const [submittingIv, setSubmittingIv] = React.useState(false);
  const [scoreDrafts, setScoreDrafts] = React.useState<Record<string, string>>({});
  const [feedbackDrafts, setFeedbackDrafts] = React.useState<Record<string, string>>({});

  // ---- Onboarding / Offboarding state ----
  const [plans, setPlans] = React.useState<HrmOnboardingPlanItem[]>([]);
  const [loadingPlans, setLoadingPlans] = React.useState(true);
  const [planFilter, setPlanFilter] = React.useState<'ALL' | HrmLifecycleType>('ALL');
  const [showPlanForm, setShowPlanForm] = React.useState(false);
  const [planUserId, setPlanUserId] = React.useState('');
  const [planType, setPlanType] = React.useState<HrmLifecycleType>('ONBOARDING');
  const [planStartDate, setPlanStartDate] = React.useState(todayIso);
  const [planTargetDate, setPlanTargetDate] = React.useState('');
  const [planMentorId, setPlanMentorId] = React.useState(me.id);
  const [planNotes, setPlanNotes] = React.useState('');
  const [submittingPlan, setSubmittingPlan] = React.useState(false);
  const [newTaskTitleByPlan, setNewTaskTitleByPlan] = React.useState<Record<string, string>>({});
  const [newTaskCatByPlan, setNewTaskCatByPlan] = React.useState<Record<string, string>>({});

  const candTableCaptionId = React.useId();

  const loadRecruitment = React.useCallback(() => {
    setLoadingRecruit(true);
    void Promise.all([listHrmJobs(), listHrmCandidates()])
      .then(([j, c]) => {
        setJobs(j);
        setCandidates(c);
        if (j.length > 0) {
          setCandJobId((prev) => prev || j[0].id);
        }
      })
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoadingRecruit(false));
  }, []);

  const loadPlans = React.useCallback(() => {
    setLoadingPlans(true);
    void listHrmOnboardingPlans()
      .then((res) => setPlans(res))
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoadingPlans(false));
  }, []);

  React.useEffect(() => {
    loadRecruitment();
    loadPlans();
  }, [loadRecruitment, loadPlans]);

  React.useEffect(() => {
    if (!planUserId && users.length > 0) {
      setPlanUserId(users[0].id);
    }
  }, [users, planUserId]);

  const detailCand = React.useMemo(
    () => (detailCandId ? (candidates.find((c) => c.id === detailCandId) ?? null) : null),
    [detailCandId, candidates],
  );

  // ---- Handlers: Jobs ----

  async function handleCreateJob(event: React.FormEvent) {
    event.preventDefault();
    if (!jobTitle.trim() || !jobDesc.trim()) {
      toast.error('Vui lòng nhập tiêu đề và mô tả vị trí tuyển dụng');
      return;
    }
    setSubmittingJob(true);
    try {
      const created = await createHrmJob({
        title: jobTitle.trim(),
        departmentId: jobDeptId || null,
        employmentType: jobType,
        headcount: Math.max(1, Number(jobHeadcount) || 1),
        salaryMinVnd: jobSalaryMin ? Number(jobSalaryMin) : null,
        salaryMaxVnd: jobSalaryMax ? Number(jobSalaryMax) : null,
        location: jobLocation.trim() || null,
        description: jobDesc.trim(),
        requirements: jobReq.trim() || null,
        deadline: jobDeadline || null,
        hiringManagerId: me.id,
      });
      setJobs((cur) => [created, ...cur]);
      setCandJobId((prev) => prev || created.id);
      setJobTitle('');
      setJobDesc('');
      setJobReq('');
      setShowJobForm(false);
      toast.success(`Đã đăng tin tuyển dụng ${created.code}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingJob(false);
    }
  }

  async function handleChangeJobStatus(jobId: string, status: HrmJobStatus) {
    try {
      const updated = await updateHrmJob(jobId, { status });
      setJobs((cur) => cur.map((j) => (j.id === jobId ? updated : j)));
      toast.success(`Đã chuyển trạng thái tin sang ${HRM_JOB_STATUS_LABELS[status]}`);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeleteJob(jobId: string) {
    try {
      await deleteHrmJob(jobId);
      setJobs((cur) => cur.filter((j) => j.id !== jobId));
      setCandidates((cur) => cur.filter((c) => c.jobId !== jobId));
      toast.success('Đã xóa tin tuyển dụng');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // ---- Handlers: Candidates & Interviews ----

  async function handleCreateCandidate(event: React.FormEvent) {
    event.preventDefault();
    if (!candJobId || !candName.trim() || !candEmail.trim()) {
      toast.error('Vui lòng chọn vị trí, nhập họ tên và email ứng viên');
      return;
    }
    setSubmittingCand(true);
    try {
      const created = await createHrmCandidate({
        jobId: candJobId,
        fullName: candName.trim(),
        email: candEmail.trim(),
        phone: candPhone.trim() || null,
        source: candSource.trim() || null,
        expectedSalaryVnd: candSalary ? Number(candSalary) : null,
        notes: candNotes.trim() || null,
      });
      setCandidates((cur) => [created, ...cur]);
      setCandName('');
      setCandEmail('');
      setCandPhone('');
      setCandSalary('');
      setCandNotes('');
      setShowCandForm(false);
      loadRecruitment();
      toast.success(`Đã thêm ứng viên ${created.fullName}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingCand(false);
    }
  }

  async function handleUpdateCandidateStage(candidateId: string, stage: HrmCandidateStage) {
    try {
      const updated = await updateHrmCandidate(candidateId, { stage });
      setCandidates((cur) => cur.map((c) => (c.id === candidateId ? updated : c)));
      loadRecruitment();
      toast.success(`Đã chuyển vòng: ${HRM_CANDIDATE_STAGE_LABELS[stage]}`);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleUpdateCandidateRating(candidateId: string, rating: number) {
    try {
      const updated = await updateHrmCandidate(candidateId, { rating });
      setCandidates((cur) => cur.map((c) => (c.id === candidateId ? updated : c)));
      toast.success(`Đã chấm ${rating}/5 sao`);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeleteCandidate(candidateId: string) {
    try {
      await deleteHrmCandidate(candidateId);
      setCandidates((cur) => cur.filter((c) => c.id !== candidateId));
      if (detailCandId === candidateId) setDetailCandId(null);
      loadRecruitment();
      toast.success('Đã xóa hồ sơ ứng viên');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleScheduleInterview(event: React.FormEvent) {
    event.preventDefault();
    if (!detailCand || !ivInterviewerId || !ivDateTime) {
      toast.error('Vui lòng chọn người phỏng vấn và thời gian phỏng vấn');
      return;
    }
    setSubmittingIv(true);
    try {
      const iso = new Date(ivDateTime).toISOString();
      await createHrmInterview({
        candidateId: detailCand.id,
        interviewerId: ivInterviewerId,
        scheduledAt: iso,
        roundName: ivRoundName.trim() || 'Phỏng vấn chuyên môn',
        location: ivLocation.trim() || null,
      });
      setIvDateTime('');
      loadRecruitment();
      toast.success('Đã đặt lịch phỏng vấn');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingIv(false);
    }
  }

  async function handleCompleteInterview(interviewId: string) {
    try {
      const rawScore = scoreDrafts[interviewId] ?? '8';
      const scoreVal = rawScore.trim() ? Number(rawScore) : undefined;
      const fbVal = feedbackDrafts[interviewId]?.trim();
      await updateHrmInterview(interviewId, {
        status: 'COMPLETED',
        ...(scoreVal !== undefined && !Number.isNaN(scoreVal) && scoreVal >= 1 && scoreVal <= 10
          ? { score: scoreVal }
          : {}),
        ...(fbVal ? { feedback: fbVal } : {}),
      });
      loadRecruitment();
      toast.success('Đã lưu nhận xét phỏng vấn');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // ---- Handlers: Onboarding / Offboarding ----

  async function handleCreatePlan(event: React.FormEvent) {
    event.preventDefault();
    if (!planUserId || !planStartDate) {
      toast.error('Vui lòng chọn nhân sự và ngày bắt đầu');
      return;
    }
    setSubmittingPlan(true);
    try {
      const created = await createHrmOnboardingPlan({
        userId: planUserId,
        type: planType,
        startDate: planStartDate,
        targetDate: planTargetDate || null,
        mentorId: planMentorId || null,
        notes: planNotes.trim() || null,
      });
      setPlans((cur) => [created, ...cur]);
      setPlanNotes('');
      setPlanTargetDate('');
      setShowPlanForm(false);
      toast.success(`Đã tạo kế hoạch (${created.totalTasks} đầu việc chuẩn)`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingPlan(false);
    }
  }

  async function handleToggleTask(taskId: string, nextDone: boolean) {
    try {
      const updatedPlan = await toggleHrmOnboardingTask(taskId, nextDone);
      setPlans((cur) => cur.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleAddTask(planId: string) {
    const title = (newTaskTitleByPlan[planId] ?? '').trim();
    if (!title) return;
    try {
      const updatedPlan = await addHrmOnboardingTask(planId, {
        title,
        category: newTaskCatByPlan[planId] || 'HR',
      });
      setPlans((cur) => cur.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)));
      setNewTaskTitleByPlan((cur) => ({ ...cur, [planId]: '' }));
      toast.success('Đã thêm đầu việc mới');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeleteTask(taskId: string) {
    try {
      const updatedPlan = await deleteHrmOnboardingTask(taskId);
      setPlans((cur) => cur.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeletePlan(planId: string) {
    try {
      await deleteHrmOnboardingPlan(planId);
      setPlans((cur) => cur.filter((p) => p.id !== planId));
      toast.success('Đã xóa kế hoạch');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // ---- Computed stats ----
  const openJobsCount = jobs.filter((j) => j.status === 'OPEN').length;
  const activePipelineCount = candidates.filter(
    (c) => c.stage === 'INTERVIEW' || c.stage === 'OFFER',
  ).length;
  const hiredCount = candidates.filter((c) => c.stage === 'HIRED').length;

  const filteredCandidates = candidates.filter((c) => {
    if (selectedJobId && c.jobId !== selectedJobId) return false;
    if (selectedStage && c.stage !== selectedStage) return false;
    return true;
  });

  const filteredPlans = plans.filter((p) =>
    planFilter === 'ALL' ? true : p.type === planFilter,
  );
  const inProgressPlansCount = plans.filter((p) => p.status === 'IN_PROGRESS').length;
  const completedPlansCount = plans.filter((p) => p.status === 'COMPLETED').length;
  const avgProgressPct =
    plans.length > 0
      ? Math.round(plans.reduce((acc, p) => acc + p.progressPct, 0) / plans.length)
      : 0;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title="Tuyển dụng & Hội nhập nhân sự"
        subtitle="Quản lý tin tuyển dụng, hồ sơ ứng viên, lịch phỏng vấn và quy trình hội nhập nhân sự mới / bàn giao nghỉ việc theo chuẩn Bộ luật Lao động VN."
      />

      <TabList
        value={activeTab}
        onChange={(k) => setActiveTab(k as 'recruitment' | 'onboarding')}
        size="sm"
        aria-label="Mục Tuyển dụng và Hội nhập"
      >
        <Tab id="hrm-tab-recruitment" value="recruitment" label={`Tuyển dụng (${openJobsCount} vị trí mở)`} />
        <Tab id="hrm-tab-onboarding" value="onboarding" label={`Hội nhập & Bàn giao (${plans.length})`} />
      </TabList>

      {activeTab === 'recruitment' ? (
        <div style={{ display: 'grid', gap: 16 }}>
          <KpiGrid
            ariaLabel="Thống kê tuyển dụng"
            items={[
              {
                id: 'rec-open',
                label: 'Vị trí đang tuyển',
                value: openJobsCount,
                note: `Tổng ${jobs.length} tin tuyển dụng`,
              },
              {
                id: 'rec-cand',
                label: 'Tổng hồ sơ ứng viên',
                value: candidates.length,
                note: 'Toàn bộ quy trình tuyển dụng',
              },
              {
                id: 'rec-pipe',
                label: 'Đang phỏng vấn / Đề nghị',
                value: activePipelineCount,
                note: 'Cần theo sát tiến độ',
              },
              {
                id: 'rec-hired',
                label: 'Đã tuyển thành công',
                value: hiredCount,
                note: 'Sẵn sàng tạo kế hoạch hội nhập',
              },
            ]}
          />

          {/* Job Postings Section */}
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
                <Heading level={2}>Tin tuyển dụng</Heading>
                <Text as="p" size="sm" color="secondary">
                  Theo dõi nhu cầu nhân sự theo phòng ban, chỉ tiêu và số lượng ứng viên từng vòng.
                </Text>
              </div>
              {canManage ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={14} aria-hidden="true" />}
                  label={showJobForm ? 'Đóng biểu mẫu' : 'Đăng tin tuyển dụng'}
                  onClick={() => setShowJobForm((v) => !v)}
                />
              ) : null}
            </div>

            {showJobForm && canManage ? (
              <form
                onSubmit={(e) => void handleCreateJob(e)}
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
                    label="Tiêu đề vị trí *"
                    value={jobTitle}
                    onChange={setJobTitle}
                    placeholder="VD: Kỹ sư Fullstack NestJS / Next.js"
                  />
                  <Selector
                    label="Phòng ban"
                    size="sm"
                    width="100%"
                    value={jobDeptId || '__ALL__'}
                    options={[
                      { value: '__ALL__', label: 'Toàn công ty' },
                      ...departments.map((d) => ({ value: d.id, label: d.name })),
                    ]}
                    onChange={(val) => setJobDeptId(val === '__ALL__' ? '' : val)}
                  />
                  <Selector
                    label="Loại hợp đồng"
                    size="sm"
                    width="100%"
                    value={jobType}
                    options={(['FIXED_TERM', 'INDEFINITE', 'PROBATION', 'SEASONAL'] as HrmContractType[]).map(
                      (t) => ({ value: t, label: HRM_CONTRACT_TYPE_LABELS[t] }),
                    )}
                    onChange={(val) => setJobType(val as HrmContractType)}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: 10 }}>
                  <TextInput
                    label="Số lượng"
                    value={jobHeadcount}
                    onChange={setJobHeadcount}
                  />
                  <TextInput
                    label="Lương tối thiểu (VNĐ)"
                    value={jobSalaryMin}
                    onChange={setJobSalaryMin}
                  />
                  <TextInput
                    label="Lương tối đa (VNĐ)"
                    value={jobSalaryMax}
                    onChange={setJobSalaryMax}
                  />
                  <TextInput
                    label="Địa điểm làm việc"
                    value={jobLocation}
                    onChange={setJobLocation}
                  />
                  <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                    <span>Hạn nộp hồ sơ</span>
                    <input
                      type="date"
                      value={jobDeadline}
                      onChange={(e) => setJobDeadline(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                </div>

                <TextInput
                  label="Mô tả công việc *"
                  value={jobDesc}
                  onChange={setJobDesc}
                  placeholder="Trách nhiệm chính, sản phẩm phụ trách..."
                />
                <TextInput
                  label="Yêu cầu ứng viên"
                  value={jobReq}
                  onChange={setJobReq}
                  placeholder="Kinh nghiệm, kỹ năng chuyên môn..."
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Hủy"
                    onClick={() => setShowJobForm(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    icon={<Briefcase size={14} aria-hidden="true" />}
                    label={submittingJob ? 'Đang lưu...' : 'Đăng tin'}
                    isDisabled={submittingJob}
                  />
                </div>
              </form>
            ) : null}

            <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
              {loadingRecruit ? (
                <LoadingSkeleton rows={3} label="Đang tải tin tuyển dụng" />
              ) : jobs.length === 0 ? (
                <EmptyState
                  inline
                  title="Chưa có tin tuyển dụng nào"
                  description="Bắt đầu bằng cách nhấn 'Đăng tin tuyển dụng' để mở vị trí mới."
                />
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: '1px solid var(--color-border)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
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
                          <Badge variant={jobStatusVariant(job.status)} label={HRM_JOB_STATUS_LABELS[job.status]} />
                          <Text as="span" size="sm" color="secondary">
                            {job.code}
                          </Text>
                          <Heading level={3}>{job.title}</Heading>
                        </div>
                        <Text as="p" size="sm" color="secondary">
                          {[
                            job.departmentName ?? 'Toàn công ty',
                            HRM_CONTRACT_TYPE_LABELS[job.employmentType],
                            `Chỉ tiêu: ${job.hiredCount}/${job.headcount}`,
                            job.salaryMinVnd || job.salaryMaxVnd
                              ? `${job.salaryMinVnd ? formatVnd(job.salaryMinVnd) : '?'} – ${job.salaryMaxVnd ? formatVnd(job.salaryMaxVnd) : '?'}`
                              : null,
                            job.location,
                            job.deadline ? `Hạn: ${job.deadline}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </div>
                      <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                        <Button
                          type="button"
                          variant={selectedJobId === job.id ? 'primary' : 'secondary'}
                          size="sm"
                          icon={<Users size={13} aria-hidden="true" />}
                          label={`Ứng viên (${job.candidateCount})`}
                          onClick={() =>
                            setSelectedJobId((cur) => (cur === job.id ? '' : job.id))
                          }
                        />
                        {canManage ? (
                          <Selector
                            label={`Trạng thái tin ${job.title}`}
                            isLabelHidden
                            size="sm"
                            value={job.status}
                            options={[
                              { value: 'OPEN', label: 'Đang tuyển' },
                              { value: 'PAUSED', label: 'Tạm dừng' },
                              { value: 'CLOSED', label: 'Đã đóng' },
                            ]}
                            onChange={(val) => void handleChangeJobStatus(job.id, val as HrmJobStatus)}
                          />
                        ) : null}
                        {isDirector ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 size={13} aria-hidden="true" />}
                            label="Xóa"
                            onClick={() => void handleDeleteJob(job.id)}
                          />
                        ) : null}
                      </div>
                    </div>
                    <Text as="p" size="sm" color="secondary">
                      {job.description}
                    </Text>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Candidate Pipeline Section */}
          <Card padding={4}>
            <div {...stylex.props(qhrmStyles.rowBetweenWrap)}>
              <VStack gap={0.5}>
                <Heading level={2}>Quy trình ứng viên &amp; Phỏng vấn</Heading>
                <Text as="p" size="sm" color="secondary">
                  Theo dõi hồ sơ ứng viên qua 6 vòng: Ứng tuyển → Sàng lọc → Phỏng vấn → Đề nghị nhận việc → Đã tuyển.
                </Text>
              </VStack>
              <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                <Selector
                  label="Lọc theo tin tuyển dụng"
                  isLabelHidden
                  size="sm"
                  value={selectedJobId || '__ALL__'}
                  options={[
                    { value: '__ALL__', label: 'Tất cả vị trí' },
                    ...jobs.map((j) => ({ value: j.id, label: j.title })),
                  ]}
                  onChange={(val) => setSelectedJobId(val === '__ALL__' ? '' : val)}
                />
                <Selector
                  label="Lọc theo vòng tuyển dụng"
                  isLabelHidden
                  size="sm"
                  value={selectedStage || '__ALL__'}
                  options={[
                    { value: '__ALL__', label: 'Tất cả vòng' },
                    ...(Object.keys(HRM_CANDIDATE_STAGE_LABELS) as HrmCandidateStage[]).map(
                      (st) => ({ value: st, label: HRM_CANDIDATE_STAGE_LABELS[st] }),
                    ),
                  ]}
                  onChange={(val) => setSelectedStage(val === '__ALL__' ? '' : val)}
                />
                {canManage && jobs.length > 0 ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={<UserPlus size={14} aria-hidden="true" />}
                    label={showCandForm ? 'Đóng' : 'Thêm ứng viên'}
                    onClick={() => setShowCandForm((v) => !v)}
                  />
                ) : null}
              </div>
            </div>

            {showCandForm && canManage ? (
              <form
                onSubmit={(e) => void handleCreateCandidate(e)}
                {...stylex.props(qhrmStyles.stackSm, qhrmStyles.sectionMarginTopMd)}
              >
                <div {...stylex.props(qhrmStyles.responsiveFormGrid)}>
                  <Selector
                    label="Vị trí ứng tuyển *"
                    size="sm"
                    width="100%"
                    value={candJobId}
                    options={jobs.map((j) => ({
                      value: j.id,
                      label: `${j.code} · ${j.title}`,
                    }))}
                    onChange={(val) => setCandJobId(val)}
                  />
                  <TextInput
                    label="Họ tên ứng viên *"
                    value={candName}
                    onChange={setCandName}
                    placeholder="Nguyễn Minh Anh"
                  />
                  <TextInput
                    label="Email *"
                    value={candEmail}
                    onChange={setCandEmail}
                    placeholder="minhanh@example.com"
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 10 }}>
                  <TextInput label="Số điện thoại" value={candPhone} onChange={setCandPhone} />
                  <TextInput label="Nguồn ứng tuyển" value={candSource} onChange={setCandSource} />
                  <TextInput
                    label="Lương mong muốn (VNĐ)"
                    value={candSalary}
                    onChange={setCandSalary}
                    placeholder="20000000"
                  />
                  <TextInput
                    label="Ghi chú nhanh"
                    value={candNotes}
                    onChange={setCandNotes}
                    placeholder="3 năm kinh nghiệm React/Node"
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Hủy"
                    onClick={() => setShowCandForm(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    label={submittingCand ? 'Đang lưu...' : 'Lưu ứng viên'}
                    isDisabled={submittingCand}
                  />
                </div>
              </form>
            ) : null}

            <div {...stylex.props(qhrmStyles.sectionMarginTopMd)}>
              {filteredCandidates.length === 0 ? (
                <EmptyState
                  inline
                  title="Chưa có hồ sơ ứng viên phù hợp"
                  description="Thêm ứng viên mới hoặc thay đổi bộ lọc vị trí/vòng tuyển dụng."
                />
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Danh sách ứng viên tuyển dụng"
                  {...stylex.props(qhrmStyles.tableScroll)}
                >
                  <Table density="balanced" dividers="rows" aria-label="Danh sách ứng viên tuyển dụng">
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Ứng viên</TableHeaderCell>
                        <TableHeaderCell>Vị trí</TableHeaderCell>
                        <TableHeaderCell>Nguồn &amp; Lương đề xuất</TableHeaderCell>
                        <TableHeaderCell>Vòng hiện tại</TableHeaderCell>
                        <TableHeaderCell>Phỏng vấn</TableHeaderCell>
                        <TableHeaderCell aria-label="Thao tác" xstyle={qhrmStyles.alignRightCell}>
                          Thao tác
                        </TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredCandidates.map((cand) => (
                        <TableRow key={cand.id}>
                          <TableCell>
                            <VStack gap={0.5}>
                              <Text size="sm" weight="semibold">{cand.fullName}</Text>
                              <Text type="supporting" color="secondary" hasTabularNumbers>
                                {[cand.email, cand.phone].filter(Boolean).join(' · ')}
                              </Text>
                            </VStack>
                          </TableCell>
                          <TableCell>
                            <VStack gap={0.5}>
                              <Text size="sm">{cand.jobTitle}</Text>
                              <Text type="supporting" color="secondary" hasTabularNumbers>
                                {cand.jobCode}
                              </Text>
                            </VStack>
                          </TableCell>
                          <TableCell>
                            <VStack gap={0.5}>
                              <Text size="sm">{cand.source ?? 'Trực tiếp'}</Text>
                              <Text type="supporting" color="secondary" hasTabularNumbers>
                                {cand.expectedSalaryVnd
                                  ? formatVnd(cand.expectedSalaryVnd)
                                  : 'Thỏa thuận'}
                              </Text>
                            </VStack>
                          </TableCell>
                          <TableCell>
                            {canManage ? (
                              <Selector
                                label={`Vòng tuyển dụng ${cand.fullName}`}
                                isLabelHidden
                                size="sm"
                                value={cand.stage}
                                options={(Object.keys(HRM_CANDIDATE_STAGE_LABELS) as HrmCandidateStage[]).map(
                                  (st) => ({
                                    value: st,
                                    label: HRM_CANDIDATE_STAGE_LABELS[st],
                                  }),
                                )}
                                onChange={(val) =>
                                  void handleUpdateCandidateStage(cand.id, val as HrmCandidateStage)
                                }
                              />
                            ) : (
                              <Badge
                                variant={stageVariant(cand.stage)}
                                label={HRM_CANDIDATE_STAGE_LABELS[cand.stage]}
                              />
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={cand.interviews.length > 0 ? 'info' : 'neutral'}
                              label={`${cand.interviews.length} lịch`}
                            />
                          </TableCell>
                          <TableCell xstyle={qhrmStyles.alignRightCell}>
                            <HStack gap={1.5} justify="end">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                icon={<CalendarPlus size={13} aria-hidden="true" />}
                                label="Phỏng vấn"
                                onClick={() => setDetailCandId(cand.id)}
                              />
                              {canManage ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  icon={<Trash2 size={13} aria-hidden="true" />}
                                  label="Xóa"
                                  onClick={() => void handleDeleteCandidate(cand.id)}
                                />
                              ) : null}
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
        </div>
      ) : (
        /* ==================== TAB 2: ONBOARDING & OFFBOARDING ==================== */
        <div style={{ display: 'grid', gap: 16 }}>
          <KpiGrid
            ariaLabel="Tổng quan hội nhập và bàn giao nhân sự"
            items={[
              {
                id: 'ob-total',
                label: 'Tổng kế hoạch',
                value: plans.length,
                note: 'Hội nhập & Bàn giao',
              },
              {
                id: 'ob-prog',
                label: 'Đang triển khai',
                value: inProgressPlansCount,
                note: 'Cần hoàn tất danh mục công việc',
              },
              {
                id: 'ob-done',
                label: 'Đã hoàn tất',
                value: completedPlansCount,
                note: '100% đầu việc hoàn thành',
              },
              {
                id: 'ob-avg',
                label: 'Tiến độ trung bình',
                value: `${avgProgressPct}%`,
                note: 'Trên toàn bộ kế hoạch',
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Button
                  variant={planFilter === 'ALL' ? 'primary' : 'ghost'}
                  size="sm"
                  label="Tất cả"
                  onClick={() => setPlanFilter('ALL')}
                />
                <Button
                  variant={planFilter === 'ONBOARDING' ? 'primary' : 'ghost'}
                  size="sm"
                  label="Hội nhập nhân sự mới"
                  onClick={() => setPlanFilter('ONBOARDING')}
                />
                <Button
                  variant={planFilter === 'OFFBOARDING' ? 'primary' : 'ghost'}
                  size="sm"
                  label="Bàn giao nghỉ việc"
                  onClick={() => setPlanFilter('OFFBOARDING')}
                />
              </div>
              {canManage ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<UserCheck size={14} aria-hidden="true" />}
                  label={showPlanForm ? 'Đóng' : 'Tạo kế hoạch mới'}
                  onClick={() => setShowPlanForm((v) => !v)}
                />
              ) : null}
            </div>

            {showPlanForm && canManage ? (
              <form
                onSubmit={(e) => void handleCreatePlan(e)}
                style={{
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: '1px solid var(--color-border)',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <div {...stylex.props(qhrmStyles.responsiveFormGrid)}>
                  <Selector
                    label="Nhân sự *"
                    size="sm"
                    width="100%"
                    value={planUserId}
                    options={users.map((u) => ({
                      value: u.id,
                      label: `${u.name} (${u.email})`,
                    }))}
                    onChange={(val) => setPlanUserId(val)}
                  />
                  <Selector
                    label="Quy trình *"
                    size="sm"
                    width="100%"
                    value={planType}
                    options={[
                      { value: 'ONBOARDING', label: 'Hội nhập nhân sự mới' },
                      { value: 'OFFBOARDING', label: 'Bàn giao & nghỉ việc' },
                    ]}
                    onChange={(val) => setPlanType(val as HrmLifecycleType)}
                  />
                  <Selector
                    label="Người hướng dẫn / Phụ trách"
                    size="sm"
                    width="100%"
                    value={planMentorId || '__NONE__'}
                    options={[
                      { value: '__NONE__', label: 'Chưa chỉ định' },
                      ...users.map((u) => ({ value: u.id, label: u.name })),
                    ]}
                    onChange={(val) => setPlanMentorId(val === '__NONE__' ? '' : val)}
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 10 }}>
                  <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                    <span>Ngày bắt đầu *</span>
                    <input
                      type="date"
                      value={planStartDate}
                      onChange={(e) => setPlanStartDate(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                    <span>Hạn hoàn thành</span>
                    <input
                      type="date"
                      value={planTargetDate}
                      onChange={(e) => setPlanTargetDate(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                  <TextInput
                    label="Ghi chú"
                    value={planNotes}
                    onChange={setPlanNotes}
                    placeholder="Hệ thống tự động tạo 6 đầu việc chuẩn doanh nghiệp Việt Nam"
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Hủy"
                    onClick={() => setShowPlanForm(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    icon={<CheckSquare size={14} aria-hidden="true" />}
                    label={submittingPlan ? 'Đang khởi tạo...' : 'Tạo kế hoạch & Danh mục chuẩn'}
                    isDisabled={submittingPlan}
                  />
                </div>
              </form>
            ) : null}
          </Card>

          {loadingPlans ? (
            <Card padding={4}>
              <LoadingSkeleton rows={4} label="Đang tải kế hoạch hội nhập và bàn giao" />
            </Card>
          ) : filteredPlans.length === 0 ? (
            <EmptyState
              title="Chưa có kế hoạch hội nhập / bàn giao nào"
              description="Tạo kế hoạch mới để tự động khởi tạo danh mục công việc hội nhập nhân sự mới hoặc bàn giao nghỉ việc theo Bộ luật Lao động VN."
            />
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              {filteredPlans.map((plan) => (
                <Card key={plan.id} padding={4}>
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
                            variant={plan.type === 'ONBOARDING' ? 'info' : 'warning'}
                            label={HRM_LIFECYCLE_TYPE_LABELS[plan.type]}
                          />
                          <Badge
                            variant={lifecycleStatusVariant(plan.status)}
                            label={HRM_LIFECYCLE_STATUS_LABELS[plan.status]}
                          />
                          <Heading level={3}>{plan.title}</Heading>
                        </div>
                        <Text as="p" size="sm" color="secondary">
                          {[
                            plan.userName,
                            plan.departmentName,
                            `Bắt đầu: ${plan.startDate}`,
                            plan.targetDate ? `Hạn: ${plan.targetDate}` : null,
                            plan.mentorName ? `Phụ trách: ${plan.mentorName}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </div>
                      {isDirector ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Trash2 size={13} aria-hidden="true" />}
                          label="Xóa kế hoạch"
                          onClick={() => void handleDeletePlan(plan.id)}
                        />
                      ) : null}
                    </div>

                    <div style={{ display: 'grid', gap: 4 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 13,
                        }}
                      >
                        <span>
                          Tiến độ hoàn thành: <strong>{plan.doneTasks}/{plan.totalTasks}</strong> đầu việc
                        </span>
                        <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{plan.progressPct}%</strong>
                      </div>
                      <progress
                        value={plan.progressPct}
                        max={100}
                        aria-label={`Tiến độ ${plan.title}`}
                        className="qhrm-progress"
                      />
                    </div>

                    <div style={{ display: 'grid', gap: 6 }}>
                      {plan.tasks.map((t) => (
                        <div
                          key={t.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              cursor: 'pointer',
                              flex: 1,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={t.isDone}
                              onChange={(e) => void handleToggleTask(t.id, e.target.checked)}
                            />
                            <span
                              style={{
                                textDecoration: t.isDone ? 'line-through' : 'none',
                                opacity: t.isDone ? 0.65 : 1,
                                fontSize: 13,
                              }}
                            >
                              {t.title}
                            </span>
                          </label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Badge
                              variant="neutral"
                              label={HRM_ONBOARDING_CATEGORY_LABELS[t.category] ?? t.category}
                            />
                            {t.completedByName ? (
                              <Text as="span" size="sm" color="secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Check size={13} strokeWidth={1.7} aria-hidden="true" />
                                {t.completedByName}
                              </Text>
                            ) : null}
                            {canManage ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Trash2 size={12} aria-hidden="true" />}
                                label="Xóa"
                                onClick={() => void handleDeleteTask(t.id)}
                              />
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>

                    {canManage ? (
                      <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                        <div {...stylex.props(qhrmStyles.flexGrowField)}>
                          <TextInput
                            label="Đầu việc mới"
                            placeholder="Thêm đầu việc mới vào danh mục..."
                            value={newTaskTitleByPlan[plan.id] ?? ''}
                            onChange={(val) =>
                              setNewTaskTitleByPlan((cur) => ({ ...cur, [plan.id]: val }))
                            }
                          />
                        </div>
                        <Selector
                          label="Nhóm đầu việc"
                          isLabelHidden
                          size="sm"
                          value={newTaskCatByPlan[plan.id] ?? 'HR'}
                          options={[
                            { value: 'HR', label: 'Nhân sự' },
                            { value: 'IT', label: 'CNTT / Kỹ thuật' },
                            { value: 'MANAGER', label: 'Quản lý' },
                            { value: 'FINANCE', label: 'Kế toán' },
                            { value: 'EMPLOYEE', label: 'Nhân viên' },
                          ]}
                          onChange={(val) =>
                            setNewTaskCatByPlan((cur) => ({ ...cur, [plan.id]: val }))
                          }
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          icon={<Plus size={14} aria-hidden="true" />}
                          label="Thêm việc"
                          onClick={() => void handleAddTask(plan.id)}
                        />
                      </div>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Candidate Detail & Interviews Drawer */}
      <DetailDrawer
        open={Boolean(detailCand)}
        onOpenChange={(open) => {
          if (!open) setDetailCandId(null);
        }}
        title={detailCand ? detailCand.fullName : 'Chi tiết ứng viên'}
        subtitle={
          detailCand
            ? `${detailCand.jobCode} · ${detailCand.jobTitle} · ${HRM_CANDIDATE_STAGE_LABELS[detailCand.stage]}`
            : undefined
        }
      >
        {detailCand ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <section className="qhrm-drawer-section">
              <Heading level={3}>Thông tin ứng viên</Heading>
              <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                <div>Email: <strong>{detailCand.email}</strong></div>
                <div>Điện thoại: <strong>{detailCand.phone ?? '—'}</strong></div>
                <div>Nguồn: <strong>{detailCand.source ?? 'Trực tiếp'}</strong></div>
                <div>
                  Lương mong muốn:{' '}
                  <strong>
                    {detailCand.expectedSalaryVnd
                      ? formatVnd(detailCand.expectedSalaryVnd)
                      : 'Thỏa thuận'}
                  </strong>
                </div>
                {detailCand.notes ? <div>Ghi chú: {detailCand.notes}</div> : null}
              </div>

              {canManage ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text as="span" size="sm" color="secondary">
                    Đánh giá:
                  </Text>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Button
                      key={star}
                      variant={detailCand.rating === star ? 'primary' : 'ghost'}
                      size="sm"
                      icon={<Star size={13} strokeWidth={1.6} aria-hidden="true" />}
                      label={String(star)}
                      aria-label={`Đánh giá ${star} sao`}
                      onClick={() => void handleUpdateCandidateRating(detailCand.id, star)}
                    />
                  ))}
                </div>
              ) : null}
            </section>

            {canManage ? (
              <section className="qhrm-drawer-section">
                <Heading level={3}>Đặt lịch phỏng vấn mới</Heading>
                <form
                  onSubmit={(e) => void handleScheduleInterview(e)}
                  style={{ display: 'grid', gap: 10 }}
                >
                  <TextInput
                    label="Tên vòng phỏng vấn"
                    value={ivRoundName}
                    onChange={setIvRoundName}
                  />
                  <Selector
                    label="Người phỏng vấn *"
                    size="sm"
                    width="100%"
                    value={ivInterviewerId}
                    options={users.map((u) => ({
                      value: u.id,
                      label: u.name,
                    }))}
                    onChange={(val) => setIvInterviewerId(val)}
                  />
                  <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                    <span>Thời gian phỏng vấn *</span>
                    <input
                      type="datetime-local"
                      value={ivDateTime}
                      onChange={(e) => setIvDateTime(e.target.value)}
                      className="qhrm-field-control"
                    />
                  </label>
                  <TextInput
                    label="Địa điểm / Liên kết phòng họp"
                    value={ivLocation}
                    onChange={setIvLocation}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      icon={<CalendarPlus size={14} aria-hidden="true" />}
                      label={submittingIv ? 'Đang đặt lịch...' : 'Đặt lịch phỏng vấn'}
                      isDisabled={submittingIv}
                    />
                  </div>
                </form>
              </section>
            ) : null}

            <section className="qhrm-drawer-section">
              <Heading level={3}>Lịch sử phỏng vấn ({detailCand.interviews.length})</Heading>
              {detailCand.interviews.length === 0 ? (
                <Text as="p" size="sm" color="secondary">
                  Chưa có buổi phỏng vấn nào được lên lịch.
                </Text>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {detailCand.interviews.map((iv) => {
                    const canScore = canManage || iv.interviewerId === me.id;
                    return (
                      <div
                        key={iv.id}
                        style={{
                          padding: 12,
                          borderRadius: 8,
                          border: '1px solid var(--color-border)',
                          display: 'grid',
                          gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong>{iv.roundName}</strong>
                          <Badge
                            variant={iv.status === 'COMPLETED' ? 'success' : 'info'}
                            label={HRM_INTERVIEW_STATUS_LABELS[iv.status]}
                          />
                        </div>
                        <Text as="p" size="sm" color="secondary">
                          Người phỏng vấn: {iv.interviewerName} ·{' '}
                          {new Date(iv.scheduledAt).toLocaleString('vi-VN')}
                          {iv.location ? ` · ${iv.location}` : ''}
                        </Text>
                        {iv.score !== null || iv.feedback ? (
                          <div style={{ fontSize: 13 }}>
                            {iv.score !== null ? <div>Điểm đánh giá: <strong>{iv.score}/10</strong></div> : null}
                            {iv.feedback ? <div>Nhận xét: {iv.feedback}</div> : null}
                          </div>
                        ) : null}
                        {canScore && iv.status === 'SCHEDULED' ? (
                          <div style={{ display: 'grid', gap: 8, marginTop: 4 }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: 8 }}>
                              <TextInput
                                label="Điểm (1–10)"
                                value={scoreDrafts[iv.id] ?? '8'}
                                onChange={(val) =>
                                  setScoreDrafts((cur) => ({ ...cur, [iv.id]: val }))
                                }
                              />
                              <TextInput
                                label="Nhận xét phỏng vấn"
                                value={feedbackDrafts[iv.id] ?? ''}
                                onChange={(val) =>
                                  setFeedbackDrafts((cur) => ({ ...cur, [iv.id]: val }))
                                }
                                placeholder="Nắm vững chuyên môn, giao tiếp tốt"
                              />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                              <Button
                                variant="secondary"
                                size="sm"
                                label="Hoàn tất & lưu nhận xét"
                                onClick={() => void handleCompleteInterview(iv.id)}
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </DetailDrawer>
    </div>
  );
}
