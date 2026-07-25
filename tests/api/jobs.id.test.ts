import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getJob, createDownloadUrl } = vi.hoisted(() => {
  return {
    getJob: vi.fn(),
    createDownloadUrl: vi.fn(),
  };
});

vi.mock('../../lib/db', () => ({ getJob }));
vi.mock('../../lib/blob', () => ({ createDownloadUrl }));

import { GET } from '../../app/api/jobs/[id]/route';

beforeEach(() => {
  getJob.mockReset();
  createDownloadUrl.mockReset();
});

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/jobs/:id', () => {
  it('returns 404 when the job does not exist', async () => {
    getJob.mockResolvedValue(null);
    const response = await GET(new Request('https://example.com'), paramsFor('missing'));
    expect(response.status).toBe(404);
  });

  it('returns queued status as-is', async () => {
    getJob.mockResolvedValue({ id: '1', status: 'queued' });
    const response = await GET(new Request('https://example.com'), paramsFor('1'));
    const body = await response.json();
    expect(body).toEqual({ status: 'queued' });
  });

  it('returns error status with the stored message', async () => {
    getJob.mockResolvedValue({ id: '1', status: 'error', errorMessage: 'Não foi possível processar este vídeo.' });
    const response = await GET(new Request('https://example.com'), paramsFor('1'));
    const body = await response.json();
    expect(body).toEqual({ status: 'error', errorMessage: 'Não foi possível processar este vídeo.' });
  });

  it('returns a signed download url when ready and not expired', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    getJob.mockResolvedValue({ id: '1', status: 'ready', blobPathname: 'jobs/1/output.mp4', expiresAt });
    createDownloadUrl.mockResolvedValue('https://blob.example/signed');

    const response = await GET(new Request('https://example.com'), paramsFor('1'));
    const body = await response.json();
    expect(body.status).toBe('ready');
    expect(body.downloadUrl).toBe('https://blob.example/signed');
  });

  it('returns expired status when the ready job has passed its expiry', async () => {
    const expiresAt = new Date(Date.now() - 60_000).toISOString();
    getJob.mockResolvedValue({ id: '1', status: 'ready', blobPathname: 'jobs/1/output.mp4', expiresAt });

    const response = await GET(new Request('https://example.com'), paramsFor('1'));
    const body = await response.json();
    expect(body.status).toBe('expired');
    expect(createDownloadUrl).not.toHaveBeenCalled();
  });

  it('returns a generic 500 error and logs the real error when getJob throws', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    getJob.mockRejectedValue(new Error('db connection lost'));

    const response = await GET(new Request('https://example.com'), paramsFor('1'));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: 'Não foi possível consultar o status do job.' });
    expect(consoleErrorSpy).toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  it('returns a generic 500 error when createDownloadUrl throws', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    getJob.mockResolvedValue({ id: '1', status: 'ready', blobPathname: 'jobs/1/output.mp4', expiresAt });
    createDownloadUrl.mockRejectedValue(new Error('blob signing failed'));

    const response = await GET(new Request('https://example.com'), paramsFor('1'));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: 'Não foi possível consultar o status do job.' });
    expect(consoleErrorSpy).toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });
});
