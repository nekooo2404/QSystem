import { z } from 'zod';

export const BackgroundJobStatusSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'DEAD',
]);
export type BackgroundJobStatus = z.infer<typeof BackgroundJobStatusSchema>;

export const BackgroundJobTypeSchema = z.enum([
  'REPORT_EXPORT',
  'RECURRING_TASKS_SWEEP',
  'SEARCH_REINDEX',
  'PAYROLL_CALCULATE',
]);
export type BackgroundJobType = z.infer<typeof BackgroundJobTypeSchema>;

export const CreateBackgroundJobSchema = z.object({
  type: BackgroundJobTypeSchema,
  payload: z.record(z.string(), z.unknown()).optional(),
  dedupKey: z.string().min(1).max(200).optional(),
});
export type CreateBackgroundJobInput = z.infer<typeof CreateBackgroundJobSchema>;

export const BackgroundJobSchema = z.object({
  id: z.string(),
  type: BackgroundJobTypeSchema,
  status: BackgroundJobStatusSchema,
  actorId: z.string(),
  payload: z.record(z.string(), z.unknown()).nullable().optional(),
  result: z.record(z.string(), z.unknown()).nullable().optional(),
  error: z.string().nullable().optional(),
  attempts: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  traceId: z.string().nullable().optional(),
  createdAt: z.string(),
  startedAt: z.string().nullable().optional(),
  finishedAt: z.string().nullable().optional(),
  updatedAt: z.string(),
});
export type BackgroundJobDto = z.infer<typeof BackgroundJobSchema>;

export const QueueMetricsSchema = z.object({
  domainEvents: z.object({
    pending: z.number().int().min(0),
    processing: z.number().int().min(0),
    processed: z.number().int().min(0),
    dead: z.number().int().min(0),
  }),
  notifications: z.object({
    pending: z.number().int().min(0),
    sent: z.number().int().min(0),
    dead: z.number().int().min(0),
  }),
  backgroundJobs: z.object({
    queued: z.number().int().min(0),
    running: z.number().int().min(0),
    completed: z.number().int().min(0),
    failed: z.number().int().min(0),
    dead: z.number().int().min(0),
  }),
});
export type QueueMetricsDto = z.infer<typeof QueueMetricsSchema>;
