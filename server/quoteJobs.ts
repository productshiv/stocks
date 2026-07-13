import { randomUUID } from 'node:crypto'

export type QuoteJobStatus = 'pending' | 'done' | 'failed'

export interface QuoteJob {
  id: string
  status: QuoteJobStatus
  quote: Record<string, unknown> | null
  error: string | null
  createdAt: number
  updatedAt: number
}

const jobs = new Map<string, QuoteJob>()
const JOB_TTL_MS = 2 * 60_000

function pruneOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS
  for (const [id, job] of jobs) {
    if (job.updatedAt < cutoff) jobs.delete(id)
  }
}

export function createQuoteJob(): QuoteJob {
  pruneOldJobs()
  const job: QuoteJob = {
    id: randomUUID(),
    status: 'pending',
    quote: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  jobs.set(job.id, job)
  return job
}

export function getQuoteJob(jobId: string): QuoteJob | undefined {
  return jobs.get(jobId)
}

export function completeQuoteJob(jobId: string, quote: Record<string, unknown>) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'done'
  job.quote = quote
  job.updatedAt = Date.now()
}

export function failQuoteJob(jobId: string, error: string) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'failed'
  job.error = error
  job.updatedAt = Date.now()
}
