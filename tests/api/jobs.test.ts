import { describe, it, expect, vi, beforeEach } from 'vitest';

const { checkRateLimit, createYtdlpSandbox, getVideoMetadata, createJob, send } = vi.hoisted(() => {
  return {
    checkRateLimit: vi.fn(),
    createYtdlpSandbox: vi.fn(),
    getVideoMetadata: vi.fn(),
    createJob: vi.fn(),
    send: vi.fn(),
  };
});

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test';
});

vi.mock('../../lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/rate-limit')>();
  return { ...actual, checkRateLimit };
});
vi.mock('../../lib/sandbox', () => ({ createYtdlpSandbox }));
vi.mock('../../lib/ytdlp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/ytdlp')>();
  return { ...actual, getVideoMetadata };
});
vi.mock('../../lib/db', () => ({ createJob }));
vi.mock('@vercel/queue', () => ({ send }));

import { POST } from '../../app/api/jobs/route';

beforeEach(() => {
  checkRateLimit.mockReset().mockResolvedValue(true);
  createYtdlpSandbox.mockReset().mockResolvedValue({});
  getVideoMetadata.mockReset().mockResolvedValue({ title: 'Video', durationSeconds: 600 });
  createJob.mockReset().mockResolvedValue({ id: 'job-1' });
  send.mockReset().mockResolvedValue({ messageId: 'msg-1' });
});

function jsonRequest(body: unknown) {
  return new Request('https://example.com/api/jobs', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
  });
}

const validBody = {
  url: 'https://youtube.com/watch?v=abc',
  wholeVideo: true,
  mediaType: 'video',
  formatId: 'video-720p',
};

describe('POST /api/jobs', () => {
  it('returns 429 when rate limited', async () => {
    checkRateLimit.mockResolvedValue(false);
    const response = await POST(jsonRequest(validBody));
    expect(response.status).toBe(429);
  });

  it('returns 400 for an invalid url', async () => {
    const response = await POST(jsonRequest({ ...validBody, url: 'not a url' }));
    expect(response.status).toBe(400);
  });

  it('returns 400 for an invalid time range when wholeVideo is false', async () => {
    const response = await POST(
      jsonRequest({ ...validBody, wholeVideo: false, startSeconds: 50, endSeconds: 10 }),
    );
    expect(response.status).toBe(400);
  });

  it('returns 400 for an unknown formatId', async () => {
    const response = await POST(jsonRequest({ ...validBody, formatId: 'nope' }));
    expect(response.status).toBe(400);
  });

  it('returns 422 when the video exceeds the duration cap', async () => {
    getVideoMetadata.mockResolvedValue({ title: 'Long', durationSeconds: 999999 });
    const response = await POST(jsonRequest(validBody));
    expect(response.status).toBe(422);
  });

  it('creates a job and enqueues it on success', async () => {
    const response = await POST(jsonRequest(validBody));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.jobId).toBe('job-1');
    expect(createJob).toHaveBeenCalledWith(
      expect.objectContaining({ url: validBody.url, mediaType: 'video', formatId: 'video-720p' }),
    );
    expect(send).toHaveBeenCalledWith(
      'video-jobs',
      expect.objectContaining({ jobId: 'job-1', url: validBody.url }),
    );
  });

  it('returns 400 with a generic message for a malformed JSON body', async () => {
    const request = new Request('https://example.com/api/jobs', {
      method: 'POST',
      body: 'not json',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
    });

    const response = await POST(request);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Requisição inválida.');
  });
});
