import { randomUUID } from 'node:crypto'

export type SwapJobStatus = 'pending' | 'done' | 'failed'

export interface SwapJob {
  id: string
  status: SwapJobStatus
  transactionHash: string | null
  error: string | null
  createdAt: number
  updatedAt: number
}

const jobs = new Map<string, SwapJob>()
const JOB_TTL_MS = 15 * 60_000

function pruneOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS
  for (const [id, job] of jobs) {
    if (job.updatedAt < cutoff) jobs.delete(id)
  }
}

export function createSwapJob(): SwapJob {
  pruneOldJobs()
  const job: SwapJob = {
    id: randomUUID(),
    status: 'pending',
    transactionHash: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  jobs.set(job.id, job)
  return job
}

export function getSwapJob(jobId: string): SwapJob | undefined {
  return jobs.get(jobId)
}

export function completeSwapJob(jobId: string, transactionHash: string) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'done'
  job.transactionHash = transactionHash
  job.updatedAt = Date.now()
}

export function failSwapJob(jobId: string, error: string) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'failed'
  job.error = error
  job.updatedAt = Date.now()
}
