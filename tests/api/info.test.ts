import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createYtdlpSandbox, getVideoMetadata } = vi.hoisted(() => {
  return { createYtdlpSandbox: vi.fn(), getVideoMetadata: vi.fn() };
});

vi.mock('../../lib/sandbox', () => ({ createYtdlpSandbox }));
vi.mock('../../lib/ytdlp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/ytdlp')>();
  return { ...actual, getVideoMetadata };
});

import { POST } from '../../app/api/info/route';

beforeEach(() => {
  createYtdlpSandbox.mockReset();
  getVideoMetadata.mockReset();
});

function jsonRequest(body: unknown) {
  return new Request('https://example.com/api/info', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

describe('POST /api/info', () => {
  it('returns 400 for an invalid url', async () => {
    const response = await POST(jsonRequest({ url: 'not a url' }));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Link inválido.');
  });

  it('returns metadata and curated formats for a valid url under the cap', async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    createYtdlpSandbox.mockResolvedValue({ stop });
    getVideoMetadata.mockResolvedValue({ title: 'Cool Video', durationSeconds: 600 });

    const response = await POST(jsonRequest({ url: 'https://youtube.com/watch?v=abc' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.title).toBe('Cool Video');
    expect(body.durationSeconds).toBe(600);
    expect(body.videoFormats.length).toBeGreaterThan(0);
    expect(body.audioFormats.length).toBeGreaterThan(0);
    for (const format of [...body.videoFormats, ...body.audioFormats]) {
      expect(Object.keys(format).sort()).toEqual(['id', 'label']);
    }
    expect(stop).toHaveBeenCalled();
  });

  it('returns 422 when the video exceeds the duration cap', async () => {
    createYtdlpSandbox.mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) });
    getVideoMetadata.mockResolvedValue({ title: 'Long Video', durationSeconds: 999999 });

    const response = await POST(jsonRequest({ url: 'https://youtube.com/watch?v=abc' }));
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('Este vídeo excede o limite de 2 horas suportado pelo serviço.');
  });

  it('returns 422 with a generic message when yt-dlp fails', async () => {
    createYtdlpSandbox.mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) });
    getVideoMetadata.mockRejectedValue(new Error('yt-dlp metadata lookup failed: Unsupported URL'));

    const response = await POST(jsonRequest({ url: 'https://example.com/not-a-video' }));
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('Não conseguimos reconhecer esse link.');
  });

  it('returns 400 with a generic message for a malformed JSON body', async () => {
    const request = new Request('https://example.com/api/info', {
      method: 'POST',
      body: 'not json',
      headers: { 'content-type': 'application/json' },
    });

    const response = await POST(request);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Requisição inválida.');
  });
});
