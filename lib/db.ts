import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL!);

export type JobStatus = 'queued' | 'processing' | 'ready' | 'error' | 'expired';

export interface Job {
  id: string;
  url: string;
  startSeconds: number | null;
  endSeconds: number | null;
  mediaType: 'video' | 'audio';
  formatId: string;
  status: JobStatus;
  errorMessage: string | null;
  blobPathname: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface JobRow {
  id: string;
  url: string;
  start_seconds: number | null;
  end_seconds: number | null;
  media_type: 'video' | 'audio';
  format_id: string;
  status: JobStatus;
  error_message: string | null;
  blob_pathname: string | null;
  expires_at: string | null;
  created_at: string;
}

function rowToJob(row: JobRow): Job {
  return {
    id: row.id,
    url: row.url,
    startSeconds: row.start_seconds,
    endSeconds: row.end_seconds,
    mediaType: row.media_type,
    formatId: row.format_id,
    status: row.status,
    errorMessage: row.error_message,
    blobPathname: row.blob_pathname,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export interface CreateJobInput {
  url: string;
  startSeconds?: number;
  endSeconds?: number;
  mediaType: 'video' | 'audio';
  formatId: string;
}

export async function createJob(input: CreateJobInput): Promise<Job> {
  const rows = (await sql`
    INSERT INTO jobs (url, start_seconds, end_seconds, media_type, format_id)
    VALUES (${input.url}, ${input.startSeconds ?? null}, ${input.endSeconds ?? null}, ${input.mediaType}, ${input.formatId})
    RETURNING *
  `) as unknown as JobRow[];
  return rowToJob(rows[0]);
}

export async function getJob(id: string): Promise<Job | null> {
  const rows = (await sql`SELECT * FROM jobs WHERE id = ${id}`) as unknown as JobRow[];
  return rows[0] ? rowToJob(rows[0]) : null;
}

export interface UpdateJobFields {
  errorMessage?: string;
  blobPathname?: string | null;
  expiresAt?: Date | null;
}

export async function updateJobStatus(
  id: string,
  status: JobStatus,
  fields: UpdateJobFields = {},
): Promise<void> {
  await sql`
    UPDATE jobs
    SET status = ${status},
        error_message = ${fields.errorMessage ?? null},
        blob_pathname = ${fields.blobPathname === undefined ? null : fields.blobPathname},
        expires_at = ${fields.expiresAt ?? null}
    WHERE id = ${id}
  `;
}

export async function listExpiredJobs(now: Date): Promise<Job[]> {
  const rows = (await sql`
    SELECT * FROM jobs
    WHERE status = 'ready' AND expires_at IS NOT NULL AND expires_at < ${now.toISOString()}
  `) as unknown as JobRow[];
  return rows.map(rowToJob);
}
