import { describe, it, expect, vi, beforeEach } from 'vitest';

const { listExpiredJobs, updateJobStatus, deletePrivateFile } = vi.hoisted(() => {
  return {
    listExpiredJobs: vi.fn(),
    updateJobStatus: vi.fn(),
    deletePrivateFile: vi.fn(),
  };
});

vi.mock('../../lib/db', () => ({ listExpiredJobs, updateJobStatus }));
vi.mock('../../lib/blob', () => ({ deletePrivateFile }));

import { GET } from '../../app/api/cron/cleanup/route';

beforeEach(() => {
  listExpiredJobs.mockReset();
  updateJobStatus.mockReset();
  deletePrivateFile.mockReset();
});

describe('GET /api/cron/cleanup', () => {
  it('deletes blobs for expired jobs and marks them expired', async () => {
    listExpiredJobs.mockResolvedValue([
      { id: 'job-1', blobPathname: 'jobs/job-1/output.mp4' },
      { id: 'job-2', blobPathname: 'jobs/job-2/output.mp3' },
    ]);
    deletePrivateFile.mockResolvedValue(undefined);

    const response = await GET();
    const body = await response.json();

    expect(deletePrivateFile).toHaveBeenCalledWith('jobs/job-1/output.mp4');
    expect(deletePrivateFile).toHaveBeenCalledWith('jobs/job-2/output.mp3');
    expect(updateJobStatus).toHaveBeenCalledWith('job-1', 'expired', { blobPathname: null });
    expect(updateJobStatus).toHaveBeenCalledWith('job-2', 'expired', { blobPathname: null });
    expect(body).toEqual({ cleaned: 2 });
  });

  it('returns cleaned: 0 when there is nothing to expire', async () => {
    listExpiredJobs.mockResolvedValue([]);
    const response = await GET();
    const body = await response.json();
    expect(body).toEqual({ cleaned: 0 });
  });

  it('continues processing remaining jobs when one deletePrivateFile call rejects', async () => {
    listExpiredJobs.mockResolvedValue([
      { id: 'job-1', blobPathname: 'jobs/job-1/output.mp4' },
      { id: 'job-2', blobPathname: 'jobs/job-2/output.mp3' },
    ]);
    deletePrivateFile.mockImplementation((pathname: string) => {
      if (pathname === 'jobs/job-1/output.mp4') {
        return Promise.reject(new Error('blob delete failed'));
      }
      return Promise.resolve(undefined);
    });
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await GET();
    const body = await response.json();

    expect(deletePrivateFile).toHaveBeenCalledWith('jobs/job-1/output.mp4');
    expect(deletePrivateFile).toHaveBeenCalledWith('jobs/job-2/output.mp3');
    expect(updateJobStatus).toHaveBeenCalledWith('job-2', 'expired', { blobPathname: null });
    expect(updateJobStatus).not.toHaveBeenCalledWith('job-1', 'expired', { blobPathname: null });
    expect(body).toEqual({ cleaned: 1 });

    consoleErrorSpy.mockRestore();
  });
});
