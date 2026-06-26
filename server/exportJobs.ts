import { randomUUID } from 'node:crypto'
import type { PrepareWalletExportResult } from './walletExport.js'

export type ExportJobStatus = 'pending' | 'done' | 'failed'

export interface ExportPrepareJob {
  id: string
  status: ExportJobStatus
  result: PrepareWalletExportResult | null
  error: string | null
  createdAt: number
  updatedAt: number
}

const jobs = new Map<string, ExportPrepareJob>()
const JOB_TTL_MS = 15 * 60_000

function pruneOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS
  for (const [id, job] of jobs) {
    if (job.updatedAt < cutoff) jobs.delete(id)
  }
}

export function createExportPrepareJob(): ExportPrepareJob {
  pruneOldJobs()
  const job: ExportPrepareJob = {
    id: randomUUID(),
    status: 'pending',
    result: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  jobs.set(job.id, job)
  return job
}

export function getExportPrepareJob(jobId: string): ExportPrepareJob | undefined {
  return jobs.get(jobId)
}

export function completeExportPrepareJob(jobId: string, result: PrepareWalletExportResult) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'done'
  job.result = result
  job.updatedAt = Date.now()
}

export function failExportPrepareJob(jobId: string, error: string) {
  const job = jobs.get(jobId)
  if (!job) return
  job.status = 'failed'
  job.error = error
  job.updatedAt = Date.now()
}
