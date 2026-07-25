// tests/api/queues.process-video.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createYtdlpSandbox, downloadMedia, uploadPrivateFile, getJob, updateJobStatus, handleCallback } =
  vi.hoisted(() => {
    return {
      createYtdlpSandbox: vi.fn(),
      downloadMedia: vi.fn(),
      uploadPrivateFile: vi.fn(),
      getJob: vi.fn(),
      updateJobStatus: vi.fn(),
      handleCallback: vi.fn(),
    };
  });

let capturedHandler: any;
handleCallback.mockImplementation((handler: any) => {
  capturedHandler = handler;
  return handler;
});

vi.mock('@vercel/queue', () => ({ handleCallback }));
vi.mock('../../lib/sandbox', () => ({ createYtdlpSandbox }));
vi.mock('../../lib/ytdlp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/ytdlp')>();
  return { ...actual, downloadMedia };
});
vi.mock('../../lib/blob', () => ({ uploadPrivateFile }));
vi.mock('../../lib/db', () => ({ getJob, updateJobStatus }));

beforeEach(async () => {
  vi.resetModules();
  createYtdlpSandbox.mockReset().mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) });
  downloadMedia.mockReset();
  uploadPrivateFile.mockReset();
  getJob.mockReset();
  updateJobStatus.mockReset();
  await import('../../app/api/queues/process-video/route');
});

const message = {
  jobId: 'job-1',
  url: 'https://youtube.com/watch?v=abc',
  mediaType: 'video' as const,
  formatId: 'video-720p',
};

describe('process-video queue consumer', () => {
  it('marks the job processing, downloads, uploads, and marks it ready', async () => {
    getJob.mockResolvedValue({ id: 'job-1', status: 'queued' });
    downloadMedia.mockResolvedValue({
      buffer: Buffer.from('data'),
      extension: 'mp4',
      contentType: 'video/mp4',
    });
    uploadPrivateFile.mockResolvedValue('jobs/job-1/output.mp4');

    await capturedHandler(message, { deliveryCount: 1 });

    expect(updateJobStatus).toHaveBeenCalledWith('job-1', 'processing');
    expect(uploadPrivateFile).toHaveBeenCalledWith(
      'jobs/job-1/output.mp4',
      Buffer.from('data'),
      'video/mp4',
    );
    expect(updateJobStatus).toHaveBeenCalledWith(
      'job-1',
      'ready',
      expect.objectContaining({ blobPathname: 'jobs/job-1/output.mp4' }),
    );
  });

  it('stops the sandbox after successful processing', async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    createYtdlpSandbox.mockResolvedValue({ stop });
    getJob.mockResolvedValue({ id: 'job-1', status: 'queued' });
    downloadMedia.mockResolvedValue({
      buffer: Buffer.from('data'),
      extension: 'mp4',
      contentType: 'video/mp4',
    });
    uploadPrivateFile.mockResolvedValue('jobs/job-1/output.mp4');

    await capturedHandler(message, { deliveryCount: 1 });

    expect(stop).toHaveBeenCalled();
  });

  it('stops the sandbox even when processing fails', async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    createYtdlpSandbox.mockResolvedValue({ stop });
    getJob.mockResolvedValue({ id: 'job-1', status: 'queued' });
    downloadMedia.mockRejectedValue(new Error('yt-dlp download failed: Video unavailable'));

    await capturedHandler(message, { deliveryCount: 1 });

    expect(stop).toHaveBeenCalled();
  });

  it('marks the job as error with a generic message when processing fails', async () => {
    getJob.mockResolvedValue({ id: 'job-1', status: 'queued' });
    downloadMedia.mockRejectedValue(new Error('yt-dlp download failed: Video unavailable'));

    await capturedHandler(message, { deliveryCount: 1 });

    expect(updateJobStatus).toHaveBeenCalledWith(
      'job-1',
      'error',
      expect.objectContaining({ errorMessage: 'Não foi possível processar este vídeo.' }),
    );
  });

  it('skips reprocessing if the job is already in a terminal state (idempotency)', async () => {
    getJob.mockResolvedValue({ id: 'job-1', status: 'ready' });

    await capturedHandler(message, { deliveryCount: 2 });

    expect(downloadMedia).not.toHaveBeenCalled();
    expect(updateJobStatus).not.toHaveBeenCalled();
  });
});
