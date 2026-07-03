import { randomUUID } from 'node:crypto'
import { updateActivity } from './activity.js'

export type SwapJobStatus = 'pending' | 'done' | 'failed'

export interface SwapJob {
  id: string
  status: SwapJobStatus
  transactionHash: string | null
  error: string | null
  createdAt: number
  updatedAt: number
  /** Linked activity-ledger row (if any) — updated to confirmed/failed on completion. */
  activityId: number | null
}

const jobs = new Map<string, SwapJob>()
const JOB_TTL_MS = 15 * 60_000

function pruneOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS
  for (const [id, job] of jobs) {
    if (job.updatedAt < cutoff) jobs.delete(id)
  }
}

export function createSwapJob(activityId?: number | null): SwapJob {
  pruneOldJobs()
  const job: SwapJob = {
    id: randomUUID(),
    status: 'pending',
    transactionHash: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    activityId: activityId ?? null,
  }
  jobs.set(job.id, job)
  return job
}

export function getSwapJob(jobId: string): SwapJob | undefined {
  return jobs.get(jobId)
}

/** Attach an activity-ledger row to a job after creation (when the id is known later). */
export function linkSwapJobActivity(jobId: string, activityId: number | null) {
  const job = jobs.get(jobId)
  if (job) job.activityId = activityId
}

export function completeSwapJob(jobId: string, transactionHash: string) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'done'
  job.transactionHash = transactionHash
  job.updatedAt = Date.now()
  if (job.activityId != null) {
    void updateActivity(job.activityId, { status: 'confirmed', txHash: transactionHash })
  }
}

export function failSwapJob(jobId: string, error: string) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'failed'
  job.error = error
  job.updatedAt = Date.now()
  if (job.activityId != null) {
    void updateActivity(job.activityId, { status: 'failed' })
  }
}
