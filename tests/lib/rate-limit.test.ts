import { describe, it, expect, vi, beforeEach } from 'vitest';

const { sqlMock } = vi.hoisted(() => ({
  sqlMock: vi.fn(),
}));

vi.mock('@neondatabase/serverless', () => ({
  neon: () => sqlMock,
}));

import { getClientIp, checkRateLimit } from '../../lib/rate-limit';

beforeEach(() => {
  sqlMock.mockReset();
});

describe('getClientIp', () => {
  it('reads the first entry of x-forwarded-for', () => {
    const request = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
    });
    expect(getClientIp(request)).toBe('203.0.113.5');
  });

  it('falls back to "unknown" when header is missing', () => {
    const request = new Request('https://example.com');
    expect(getClientIp(request)).toBe('unknown');
  });
});

describe('checkRateLimit', () => {
  it('allows the request when count is within the limit', async () => {
    sqlMock.mockResolvedValue([{ request_count: 3 }]);
    expect(await checkRateLimit('1.2.3.4')).toBe(true);
  });

  it('rejects the request when count exceeds the limit', async () => {
    sqlMock.mockResolvedValue([{ request_count: 6 }]);
    expect(await checkRateLimit('1.2.3.4')).toBe(false);
  });
});
