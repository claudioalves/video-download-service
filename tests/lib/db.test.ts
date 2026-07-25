// tests/lib/db.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sqlMock = vi.hoisted(() => vi.fn());

vi.mock('@neondatabase/serverless', () => ({
  neon: () => sqlMock,
}));

import { createJob, getJob, updateJobStatus, listExpiredJobs } from '../../lib/db';

beforeEach(() => {
  sqlMock.mockReset();
});

const dbRow = {
  id: 'job-1',
  url: 'https://example.com/v',
  start_seconds: 10,
  end_seconds: 20,
  media_type: 'video',
  format_id: 'video-720p',
  status: 'queued',
  error_message: null,
  blob_pathname: null,
  expires_at: null,
  created_at: '2026-07-24T00:00:00.000Z',
};

describe('createJob', () => {
  it('inserts a job and returns the mapped row', async () => {
    sqlMock.mockResolvedValue([dbRow]);
    const job = await createJob({
      url: 'https://example.com/v',
      startSeconds: 10,
      endSeconds: 20,
      mediaType: 'video',
      formatId: 'video-720p',
    });
    expect(job.id).toBe('job-1');
    expect(job.status).toBe('queued');
    expect(job.startSeconds).toBe(10);
  });
});

describe('getJob', () => {
  it('returns null when no row is found', async () => {
    sqlMock.mockResolvedValue([]);
    expect(await getJob('missing')).toBeNull();
  });

  it('returns the mapped job when found', async () => {
    sqlMock.mockResolvedValue([dbRow]);
    const job = await getJob('job-1');
    expect(job?.mediaType).toBe('video');
  });
});

describe('updateJobStatus', () => {
  it('calls sql to update status and optional fields', async () => {
    sqlMock.mockResolvedValue([]);
    await updateJobStatus('job-1', 'ready', {
      blobPathname: 'jobs/job-1/output.mp4',
      expiresAt: new Date('2026-07-24T01:00:00.000Z'),
    });
    expect(sqlMock).toHaveBeenCalled();
  });
});

describe('listExpiredJobs', () => {
  it('returns mapped rows for jobs past their expiry', async () => {
    sqlMock.mockResolvedValue([{ ...dbRow, status: 'ready', expires_at: '2026-07-24T00:00:00.000Z' }]);
    const jobs = await listExpiredJobs(new Date('2026-07-24T01:00:00.000Z'));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].status).toBe('ready');
  });
});
