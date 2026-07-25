import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL!);

const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 5;

export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (!forwardedFor) return 'unknown';
  return forwardedFor.split(',')[0].trim();
}

export async function checkRateLimit(ip: string, now: Date = new Date()): Promise<boolean> {
  const cutoff = new Date(now.getTime() - WINDOW_MS).toISOString();
  const rows = (await sql`
    INSERT INTO rate_limits (ip, window_start, request_count)
    VALUES (${ip}, ${now.toISOString()}, 1)
    ON CONFLICT (ip) DO UPDATE SET
      request_count = CASE
        WHEN rate_limits.window_start < ${cutoff} THEN 1
        ELSE rate_limits.request_count + 1
      END,
      window_start = CASE
        WHEN rate_limits.window_start < ${cutoff} THEN ${now.toISOString()}
        ELSE rate_limits.window_start
      END
    RETURNING request_count
  `) as unknown as { request_count: number }[];

  return rows[0].request_count <= MAX_REQUESTS;
}
