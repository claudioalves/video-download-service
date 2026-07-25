# Video Downloader Backend + Web (MVP) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a public, anonymous, ad-supported Next.js site on Vercel that lets a user paste a link from any yt-dlp-supported site, choose a time range (or whole video), choose video or audio, choose a curated format, and download the processed result.

**Architecture:** Next.js App Router API routes accept a job request, validate it (including a yt-dlp metadata lookup done inside a Vercel Sandbox), enqueue it on Vercel Queues, and a queue-consumer route processes it in a fresh Vercel Sandbox (yt-dlp + ffmpeg), uploading the result to a private Vercel Blob store and exposing a short-lived signed URL. Job state lives in Postgres (Neon). A Vercel Cron job deletes expired blobs.

**Tech Stack:** Next.js (App Router, TypeScript), `@vercel/sandbox`, `@vercel/queue`, `@vercel/blob`, `@neondatabase/serverless` (Postgres), Vitest for tests.

## Global Constraints

- Public, anonymous use — no login/accounts (per spec).
- Duration cap: 2 hours (7200 seconds) per video — enforced before any heavy processing.
- Format choices are a curated list, not the full yt-dlp format matrix: video = MP4 at best/1080p/720p/480p; audio = MP3/M4A.
- Download links expire ~1 hour after the file becomes ready; expired blobs are deleted by cron.
- Rate limiting is IP-based (no accounts to key off of).
- Every user-facing error message must be generic/non-technical (see spec's error table) — real error detail is only logged server-side (`console.error`), never returned to the client.
- All monetary/ads integration is placeholder-only in this plan (a slot `<div>`), no real ad network wiring — out of scope per spec.

---

## Prerequisites (manual, one-time, not code tasks)

These must exist before Task 11 (queue consumer) and Task 9 (db) can run against real infrastructure. Local unit/integration tests in this plan run against mocks and do **not** require these to be provisioned first — provision before deploying to Vercel.

1. Vercel project created and linked (`vercel link`).
2. A Neon Postgres database provisioned via the Vercel Marketplace, giving a `DATABASE_URL` environment variable.
3. A private Vercel Blob store created and attached to the project (`vercel blob create-store <name> --access private`), giving a `BLOB_READ_WRITE_TOKEN` environment variable.
4. `vercel env pull` to populate `.env.local` for local development.

---

### Task 1: Project scaffold & tooling

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `next.config.ts`
- Create: `vitest.config.ts`
- Create: `.env.example`
- Create: `app/layout.tsx`
- Create: `app/globals.css`
- Test: `tests/smoke.test.ts`

**Interfaces:**
- Produces: a working `npm run dev`, `npm run build`, and `npm test` (Vitest) command that later tasks build on.

- [ ] **Step 1: Scaffold the Next.js app**

```bash
npx create-next-app@latest . --typescript --app --eslint --tailwind=false --src-dir=false --import-alias "@/*" --use-npm --yes
```

- [ ] **Step 2: Install additional dependencies**

```bash
npm install @vercel/sandbox @vercel/queue @vercel/blob @neondatabase/serverless
npm install -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom
```

- [ ] **Step 3: Add Vitest config**

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: true,
  },
});
```

- [ ] **Step 4: Add test script to package.json**

Edit `package.json` `scripts` block to include:

```json
"test": "vitest run"
```

- [ ] **Step 5: Add `.env.example`**

```bash
# .env.example
DATABASE_URL=
BLOB_READ_WRITE_TOKEN=
```

- [ ] **Step 6: Write a smoke test to verify the harness works**

```typescript
// tests/smoke.test.ts
import { describe, it, expect } from 'vitest';

describe('test harness', () => {
  it('runs', () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 7: Run the test suite**

Run: `npm test`
Expected: 1 passed (`tests/smoke.test.ts`)

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js app with Vitest"
```

---

### Task 2: Time helpers (`lib/time.ts`)

**Files:**
- Create: `lib/time.ts`
- Test: `tests/lib/time.test.ts`

**Interfaces:**
- Produces: `secondsToTimestamp(totalSeconds: number): string` — used by Task 7 (`lib/ytdlp.ts`) to build `--download-sections` ranges.

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/time.test.ts
import { describe, it, expect } from 'vitest';
import { secondsToTimestamp } from '../../lib/time';

describe('secondsToTimestamp', () => {
  it('formats zero as 00:00:00', () => {
    expect(secondsToTimestamp(0)).toBe('00:00:00');
  });

  it('formats seconds under a minute', () => {
    expect(secondsToTimestamp(45)).toBe('00:00:45');
  });

  it('formats minutes and seconds', () => {
    expect(secondsToTimestamp(125)).toBe('00:02:05');
  });

  it('formats hours, minutes and seconds', () => {
    expect(secondsToTimestamp(3661)).toBe('01:01:01');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/time.test.ts`
Expected: FAIL with "Cannot find module '../../lib/time'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/time.ts
export function secondsToTimestamp(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/time.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/time.ts tests/lib/time.test.ts
git commit -m "feat: add seconds-to-timestamp helper"
```

---

### Task 3: Curated formats (`lib/formats.ts`)

**Files:**
- Create: `lib/formats.ts`
- Test: `tests/lib/formats.test.ts`

**Interfaces:**
- Produces: `VideoFormat`, `AudioFormat` types; `VIDEO_FORMATS`, `AUDIO_FORMATS` arrays; `findVideoFormat(id)`, `findAudioFormat(id)`, `validateFormatId(mediaType, formatId)` — used by Task 4 (`lib/validation.ts`), Task 7 (`lib/ytdlp.ts`), Task 10 (`/api/info`), Task 11 (`/api/jobs`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/formats.test.ts
import { describe, it, expect } from 'vitest';
import { VIDEO_FORMATS, AUDIO_FORMATS, findVideoFormat, findAudioFormat, validateFormatId } from '../../lib/formats';

describe('formats', () => {
  it('exposes 4 curated video formats', () => {
    expect(VIDEO_FORMATS).toHaveLength(4);
    expect(VIDEO_FORMATS.map((f) => f.id)).toEqual([
      'video-best',
      'video-1080p',
      'video-720p',
      'video-480p',
    ]);
  });

  it('exposes 2 curated audio formats', () => {
    expect(AUDIO_FORMATS.map((f) => f.id)).toEqual(['audio-mp3', 'audio-m4a']);
  });

  it('finds a video format by id', () => {
    expect(findVideoFormat('video-720p')?.label).toBe('720p (MP4)');
  });

  it('returns undefined for unknown video format id', () => {
    expect(findVideoFormat('nope')).toBeUndefined();
  });

  it('finds an audio format by id', () => {
    expect(findAudioFormat('audio-mp3')?.audioFormat).toBe('mp3');
  });

  it('validates a known format id', () => {
    expect(validateFormatId('video', 'video-1080p')).toEqual({ valid: true });
  });

  it('rejects an unknown format id', () => {
    expect(validateFormatId('audio', 'audio-wav')).toEqual({
      valid: false,
      error: 'Formato inválido.',
    });
  });

  it('rejects a video format id when mediaType is audio', () => {
    expect(validateFormatId('audio', 'video-best')).toEqual({
      valid: false,
      error: 'Formato inválido.',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/formats.test.ts`
Expected: FAIL with "Cannot find module '../../lib/formats'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/formats.ts
export interface VideoFormat {
  id: string;
  label: string;
  selector: string;
}

export interface AudioFormat {
  id: string;
  label: string;
  audioFormat: string;
}

export const VIDEO_FORMATS: VideoFormat[] = [
  {
    id: 'video-best',
    label: 'Melhor qualidade (MP4)',
    selector: 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/b[ext=mp4]',
  },
  {
    id: 'video-1080p',
    label: '1080p (MP4)',
    selector: 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/b',
  },
  {
    id: 'video-720p',
    label: '720p (MP4)',
    selector: 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/b',
  },
  {
    id: 'video-480p',
    label: '480p (MP4)',
    selector: 'bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/b',
  },
];

export const AUDIO_FORMATS: AudioFormat[] = [
  { id: 'audio-mp3', label: 'MP3', audioFormat: 'mp3' },
  { id: 'audio-m4a', label: 'M4A', audioFormat: 'm4a' },
];

export function findVideoFormat(id: string): VideoFormat | undefined {
  return VIDEO_FORMATS.find((f) => f.id === id);
}

export function findAudioFormat(id: string): AudioFormat | undefined {
  return AUDIO_FORMATS.find((f) => f.id === id);
}

export function validateFormatId(
  mediaType: 'video' | 'audio',
  formatId: string,
): { valid: boolean; error?: string } {
  const found = mediaType === 'video' ? findVideoFormat(formatId) : findAudioFormat(formatId);
  if (!found) return { valid: false, error: 'Formato inválido.' };
  return { valid: true };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/formats.test.ts`
Expected: PASS (8 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/formats.ts tests/lib/formats.test.ts
git commit -m "feat: add curated video/audio format list"
```

---

### Task 4: Input validation (`lib/validation.ts`)

**Files:**
- Create: `lib/validation.ts`
- Test: `tests/lib/validation.test.ts`

**Interfaces:**
- Consumes: none (pure functions).
- Produces: `MAX_DURATION_SECONDS`, `validateUrl(url)`, `validateTimeRange(startSeconds, endSeconds, durationSeconds)`, `validateDurationCap(durationSeconds)` — used by Task 10 (`/api/info`) and Task 11 (`/api/jobs`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/validation.test.ts
import { describe, it, expect } from 'vitest';
import {
  MAX_DURATION_SECONDS,
  validateUrl,
  validateTimeRange,
  validateDurationCap,
} from '../../lib/validation';

describe('validateUrl', () => {
  it('rejects empty string', () => {
    expect(validateUrl('')).toEqual({ valid: false, error: 'Informe um link.' });
  });

  it('rejects a non-URL string', () => {
    expect(validateUrl('not a url')).toEqual({ valid: false, error: 'Link inválido.' });
  });

  it('rejects a non-http(s) protocol', () => {
    expect(validateUrl('ftp://example.com/video')).toEqual({
      valid: false,
      error: 'O link deve começar com http:// ou https://.',
    });
  });

  it('accepts a valid https URL', () => {
    expect(validateUrl('https://youtube.com/watch?v=abc')).toEqual({ valid: true });
  });
});

describe('validateTimeRange', () => {
  it('rejects negative start', () => {
    expect(validateTimeRange(-1, 10, 100)).toEqual({
      valid: false,
      error: 'Tempo de início não pode ser negativo.',
    });
  });

  it('rejects end <= start', () => {
    expect(validateTimeRange(10, 10, 100)).toEqual({
      valid: false,
      error: 'Tempo de fim deve ser maior que o tempo de início.',
    });
  });

  it('rejects end beyond duration', () => {
    expect(validateTimeRange(0, 200, 100)).toEqual({
      valid: false,
      error: 'Tempo de fim excede a duração do vídeo.',
    });
  });

  it('accepts a valid range', () => {
    expect(validateTimeRange(0, 50, 100)).toEqual({ valid: true });
  });
});

describe('validateDurationCap', () => {
  it('accepts a video under the cap', () => {
    expect(validateDurationCap(3600)).toEqual({ valid: true });
  });

  it('rejects a video over the cap', () => {
    expect(validateDurationCap(MAX_DURATION_SECONDS + 1)).toEqual({
      valid: false,
      error: 'Este vídeo excede o limite de 2 horas suportado pelo serviço.',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/validation.test.ts`
Expected: FAIL with "Cannot find module '../../lib/validation'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/validation.ts
export const MAX_DURATION_SECONDS = 2 * 60 * 60;

export function validateUrl(url: string): { valid: boolean; error?: string } {
  if (!url || url.trim().length === 0) {
    return { valid: false, error: 'Informe um link.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { valid: false, error: 'Link inválido.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'O link deve começar com http:// ou https://.' };
  }
  return { valid: true };
}

export function validateTimeRange(
  startSeconds: number,
  endSeconds: number,
  durationSeconds: number,
): { valid: boolean; error?: string } {
  if (startSeconds < 0) {
    return { valid: false, error: 'Tempo de início não pode ser negativo.' };
  }
  if (endSeconds <= startSeconds) {
    return { valid: false, error: 'Tempo de fim deve ser maior que o tempo de início.' };
  }
  if (endSeconds > durationSeconds) {
    return { valid: false, error: 'Tempo de fim excede a duração do vídeo.' };
  }
  return { valid: true };
}

export function validateDurationCap(durationSeconds: number): { valid: boolean; error?: string } {
  if (durationSeconds > MAX_DURATION_SECONDS) {
    return {
      valid: false,
      error: 'Este vídeo excede o limite de 2 horas suportado pelo serviço.',
    };
  }
  return { valid: true };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/validation.test.ts`
Expected: PASS (10 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/validation.ts tests/lib/validation.test.ts
git commit -m "feat: add input validation helpers"
```

---

### Task 5: yt-dlp command builders and execution wrappers (`lib/ytdlp.ts`)

**Files:**
- Create: `lib/ytdlp.ts`
- Test: `tests/lib/ytdlp.test.ts`

**Interfaces:**
- Consumes: `secondsToTimestamp` (Task 2), `findVideoFormat`/`findAudioFormat` (Task 3).
- Produces: `VideoMetadata`, `DownloadOptions`, `DownloadResult`, `SandboxLike` types; `buildMetadataCommand(url)`, `buildDownloadCommand(options)` (pure), `getVideoMetadata(sandbox, url)`, `downloadMedia(sandbox, options)` — used by Task 10 (`/api/info`) and Task 11 (`/api/queues/process-video`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/ytdlp.test.ts
import { describe, it, expect, vi } from 'vitest';
import {
  buildMetadataCommand,
  buildDownloadCommand,
  getVideoMetadata,
  downloadMedia,
} from '../../lib/ytdlp';

function fakeResult(exitCode: number, stdout: string, stderr = '') {
  return {
    exitCode,
    stdout: async () => stdout,
    stderr: async () => stderr,
  };
}

describe('buildMetadataCommand', () => {
  it('builds a -j command for the given url', () => {
    expect(buildMetadataCommand('https://example.com/v')).toEqual({
      cmd: 'yt-dlp',
      args: ['-j', 'https://example.com/v'],
    });
  });
});

describe('buildDownloadCommand', () => {
  it('builds a full-video mp4 command with no time range', () => {
    const result = buildDownloadCommand({
      url: 'https://example.com/v',
      mediaType: 'video',
      formatId: 'video-720p',
    });
    expect(result.cmd).toBe('yt-dlp');
    expect(result.args).toContain('-f');
    expect(result.args).toContain('--merge-output-format');
    expect(result.args).toContain('mp4');
    expect(result.args).not.toContain('--download-sections');
    expect(result.args[result.args.length - 1]).toBe('https://example.com/v');
  });

  it('builds a clipped command with --download-sections', () => {
    const result = buildDownloadCommand({
      url: 'https://example.com/v',
      mediaType: 'video',
      formatId: 'video-best',
      startSeconds: 90,
      endSeconds: 240,
    });
    expect(result.args).toContain('--download-sections');
    const idx = result.args.indexOf('--download-sections');
    expect(result.args[idx + 1]).toBe('*00:01:30-00:04:00');
    expect(result.args).toContain('--force-keyframes-at-cuts');
  });

  it('builds an audio-only mp3 command', () => {
    const result = buildDownloadCommand({
      url: 'https://example.com/v',
      mediaType: 'audio',
      formatId: 'audio-mp3',
    });
    expect(result.args).toContain('-x');
    expect(result.args).toContain('--audio-format');
    expect(result.args).toContain('mp3');
  });

  it('throws for an unknown video format id', () => {
    expect(() =>
      buildDownloadCommand({ url: 'u', mediaType: 'video', formatId: 'nope' }),
    ).toThrow('Unknown video format: nope');
  });

  it('throws for an unknown audio format id', () => {
    expect(() =>
      buildDownloadCommand({ url: 'u', mediaType: 'audio', formatId: 'nope' }),
    ).toThrow('Unknown audio format: nope');
  });
});

describe('getVideoMetadata', () => {
  it('parses title and rounded duration from yt-dlp JSON output', async () => {
    const sandbox = {
      runCommand: vi.fn().mockResolvedValue(
        fakeResult(0, JSON.stringify({ title: 'My Video', duration: 125.7 })),
      ),
      readFileToBuffer: vi.fn(),
    };
    const metadata = await getVideoMetadata(sandbox, 'https://example.com/v');
    expect(metadata).toEqual({ title: 'My Video', durationSeconds: 126 });
  });

  it('throws with stderr content when yt-dlp exits non-zero', async () => {
    const sandbox = {
      runCommand: vi.fn().mockResolvedValue(fakeResult(1, '', 'Unsupported URL')),
      readFileToBuffer: vi.fn(),
    };
    await expect(getVideoMetadata(sandbox, 'https://example.com/v')).rejects.toThrow(
      'Unsupported URL',
    );
  });
});

describe('downloadMedia', () => {
  it('runs the download, lists the output file, and reads it as a buffer', async () => {
    const runCommand = vi
      .fn()
      .mockResolvedValueOnce(fakeResult(0, ''))
      .mockResolvedValueOnce(fakeResult(0, '/vercel/sandbox/output.mp4\n'));
    const readFileToBuffer = vi.fn().mockResolvedValue(Buffer.from('binary-data'));
    const sandbox = { runCommand, readFileToBuffer };

    const result = await downloadMedia(sandbox, {
      url: 'https://example.com/v',
      mediaType: 'video',
      formatId: 'video-720p',
    });

    expect(result.extension).toBe('mp4');
    expect(result.contentType).toBe('video/mp4');
    expect(result.buffer.toString()).toBe('binary-data');
    expect(readFileToBuffer).toHaveBeenCalledWith({ path: '/vercel/sandbox/output.mp4' });
  });

  it('throws when the download command itself fails', async () => {
    const sandbox = {
      runCommand: vi.fn().mockResolvedValue(fakeResult(1, '', 'Video unavailable')),
      readFileToBuffer: vi.fn(),
    };
    await expect(
      downloadMedia(sandbox, { url: 'u', mediaType: 'video', formatId: 'video-720p' }),
    ).rejects.toThrow('Video unavailable');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/ytdlp.test.ts`
Expected: FAIL with "Cannot find module '../../lib/ytdlp'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/ytdlp.ts
import { secondsToTimestamp } from './time';
import { findVideoFormat, findAudioFormat } from './formats';

export interface VideoMetadata {
  title: string;
  durationSeconds: number;
}

export interface DownloadOptions {
  url: string;
  mediaType: 'video' | 'audio';
  formatId: string;
  startSeconds?: number;
  endSeconds?: number;
}

export interface DownloadResult {
  buffer: Buffer;
  extension: string;
  contentType: string;
}

export interface SandboxCommandResult {
  exitCode: number;
  stdout(): Promise<string>;
  stderr(): Promise<string>;
}

export interface SandboxLike {
  runCommand(cmd: string, args: string[]): Promise<SandboxCommandResult>;
  readFileToBuffer(opts: { path: string }): Promise<Buffer | null>;
}

const OUTPUT_TEMPLATE = '/vercel/sandbox/output.%(ext)s';

const CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

export function buildMetadataCommand(url: string): { cmd: string; args: string[] } {
  return { cmd: 'yt-dlp', args: ['-j', url] };
}

export function buildDownloadCommand(options: DownloadOptions): { cmd: string; args: string[] } {
  const args: string[] = [];

  if (options.startSeconds !== undefined && options.endSeconds !== undefined) {
    const range = `*${secondsToTimestamp(options.startSeconds)}-${secondsToTimestamp(options.endSeconds)}`;
    args.push('--download-sections', range, '--force-keyframes-at-cuts');
  }

  if (options.mediaType === 'audio') {
    const format = findAudioFormat(options.formatId);
    if (!format) throw new Error(`Unknown audio format: ${options.formatId}`);
    args.push('-x', '--audio-format', format.audioFormat, '--audio-quality', '0');
  } else {
    const format = findVideoFormat(options.formatId);
    if (!format) throw new Error(`Unknown video format: ${options.formatId}`);
    args.push('-f', format.selector, '--merge-output-format', 'mp4');
  }

  args.push('-o', OUTPUT_TEMPLATE, options.url);
  return { cmd: 'yt-dlp', args };
}

export async function getVideoMetadata(sandbox: SandboxLike, url: string): Promise<VideoMetadata> {
  const { cmd, args } = buildMetadataCommand(url);
  const result = await sandbox.runCommand(cmd, args);
  if (result.exitCode !== 0) {
    throw new Error(`yt-dlp metadata lookup failed: ${await result.stderr()}`);
  }
  const parsed = JSON.parse(await result.stdout());
  return { title: parsed.title, durationSeconds: Math.round(parsed.duration) };
}

export async function downloadMedia(
  sandbox: SandboxLike,
  options: DownloadOptions,
): Promise<DownloadResult> {
  const { cmd, args } = buildDownloadCommand(options);
  const result = await sandbox.runCommand(cmd, args);
  if (result.exitCode !== 0) {
    throw new Error(`yt-dlp download failed: ${await result.stderr()}`);
  }

  const listResult = await sandbox.runCommand('sh', ['-c', 'ls /vercel/sandbox/output.*']);
  const outputPath = (await listResult.stdout()).trim().split('\n')[0];
  if (!outputPath) {
    throw new Error('yt-dlp did not produce an output file');
  }

  const extension = outputPath.split('.').pop()!;
  const buffer = await sandbox.readFileToBuffer({ path: outputPath });
  if (!buffer) {
    throw new Error('Failed to read output file from sandbox');
  }

  return { buffer, extension, contentType: CONTENT_TYPES[extension] ?? 'application/octet-stream' };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/ytdlp.test.ts`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/ytdlp.ts tests/lib/ytdlp.test.ts
git commit -m "feat: add yt-dlp command builders and execution wrappers"
```

---

### Task 6: Sandbox provisioning (`lib/sandbox.ts`)

**Files:**
- Create: `lib/sandbox.ts`
- Test: `tests/lib/sandbox.test.ts`

**Interfaces:**
- Consumes: `@vercel/sandbox`'s `Sandbox.create`.
- Produces: `createYtdlpSandbox(): Promise<Sandbox>` — used by Task 10 (`/api/info`) and Task 11 (`/api/queues/process-video`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/sandbox.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const runCommand = vi.fn();
const mockSandbox = { runCommand };

vi.mock('@vercel/sandbox', () => ({
  Sandbox: { create: vi.fn().mockResolvedValue(mockSandbox) },
}));

import { Sandbox } from '@vercel/sandbox';
import { createYtdlpSandbox } from '../../lib/sandbox';

function fakeResult(exitCode: number, stderr = '') {
  return { exitCode, stdout: async () => '', stderr: async () => stderr };
}

beforeEach(() => {
  runCommand.mockReset();
  (Sandbox.create as any).mockClear();
});

describe('createYtdlpSandbox', () => {
  it('creates a python3.13 sandbox with a 30 minute timeout', async () => {
    runCommand.mockResolvedValue(fakeResult(0));
    await createYtdlpSandbox();
    expect(Sandbox.create).toHaveBeenCalledWith({
      runtime: 'python3.13',
      timeout: 30 * 60 * 1000,
    });
  });

  it('installs ffmpeg then yt-dlp and returns the sandbox', async () => {
    runCommand.mockResolvedValue(fakeResult(0));
    const sandbox = await createYtdlpSandbox();
    expect(runCommand).toHaveBeenNthCalledWith(1, {
      cmd: 'dnf',
      args: ['install', '-y', 'ffmpeg'],
      sudo: true,
    });
    expect(runCommand).toHaveBeenNthCalledWith(2, 'pip3', ['install', '-U', 'yt-dlp']);
    expect(sandbox).toBe(mockSandbox);
  });

  it('throws if ffmpeg install fails', async () => {
    runCommand.mockResolvedValueOnce(fakeResult(1, 'no space left on device'));
    await expect(createYtdlpSandbox()).rejects.toThrow('Failed to install ffmpeg');
  });

  it('throws if yt-dlp install fails', async () => {
    runCommand
      .mockResolvedValueOnce(fakeResult(0))
      .mockResolvedValueOnce(fakeResult(1, 'network error'));
    await expect(createYtdlpSandbox()).rejects.toThrow('Failed to install yt-dlp');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/sandbox.test.ts`
Expected: FAIL with "Cannot find module '../../lib/sandbox'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/sandbox.ts
import { Sandbox } from '@vercel/sandbox';

const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000;

export async function createYtdlpSandbox() {
  const sandbox = await Sandbox.create({
    runtime: 'python3.13',
    timeout: SANDBOX_TIMEOUT_MS,
  });

  const ffmpegInstall = await sandbox.runCommand({
    cmd: 'dnf',
    args: ['install', '-y', 'ffmpeg'],
    sudo: true,
  });
  if (ffmpegInstall.exitCode !== 0) {
    throw new Error(`Failed to install ffmpeg: ${await ffmpegInstall.stderr()}`);
  }

  const ytdlpInstall = await sandbox.runCommand('pip3', ['install', '-U', 'yt-dlp']);
  if (ytdlpInstall.exitCode !== 0) {
    throw new Error(`Failed to install yt-dlp: ${await ytdlpInstall.stderr()}`);
  }

  return sandbox;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/sandbox.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/sandbox.ts tests/lib/sandbox.test.ts
git commit -m "feat: add yt-dlp sandbox provisioning helper"
```

---

### Task 7: Database schema and job store (`lib/db.ts`)

**Files:**
- Create: `db/schema.sql`
- Create: `lib/db.ts`
- Test: `tests/lib/db.test.ts`

**Interfaces:**
- Consumes: `@neondatabase/serverless`'s `neon()`.
- Produces: `JobStatus`, `Job` types; `createJob(input)`, `getJob(id)`, `updateJobStatus(id, status, fields?)`, `listExpiredJobs(now)` — used by Task 10-13 (all API routes).

- [ ] **Step 1: Write the schema file**

```sql
-- db/schema.sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url TEXT NOT NULL,
  start_seconds INTEGER,
  end_seconds INTEGER,
  media_type TEXT NOT NULL CHECK (media_type IN ('video', 'audio')),
  format_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'ready', 'error', 'expired')),
  error_message TEXT,
  blob_pathname TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rate_limits (
  ip TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0
);
```

- [ ] **Step 2: Write the failing test**

Tests mock the `@neondatabase/serverless` tagged-template client so they run without a real database.

```typescript
// tests/lib/db.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sqlMock = vi.fn();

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
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/lib/db.test.ts`
Expected: FAIL with "Cannot find module '../../lib/db'"

- [ ] **Step 4: Write minimal implementation**

```typescript
// lib/db.ts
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
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/lib/db.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 6: Commit**

```bash
git add db/schema.sql lib/db.ts tests/lib/db.test.ts
git commit -m "feat: add jobs schema and db access layer"
```

---

### Task 8: Rate limiting (`lib/rate-limit.ts`)

**Files:**
- Create: `lib/rate-limit.ts`
- Test: `tests/lib/rate-limit.test.ts`

**Interfaces:**
- Consumes: `@neondatabase/serverless`'s `neon()`.
- Produces: `getClientIp(request: Request): string`, `checkRateLimit(ip: string, now?: Date): Promise<boolean>` — used by Task 11 (`/api/jobs`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/rate-limit.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sqlMock = vi.fn();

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/rate-limit.test.ts`
Expected: FAIL with "Cannot find module '../../lib/rate-limit'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/rate-limit.ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/rate-limit.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/rate-limit.ts tests/lib/rate-limit.test.ts
git commit -m "feat: add IP-based rate limiting"
```

---

### Task 9: Blob storage wrapper (`lib/blob.ts`)

**Files:**
- Create: `lib/blob.ts`
- Test: `tests/lib/blob.test.ts`

**Interfaces:**
- Consumes: `@vercel/blob`'s `put`, `del`, `issueSignedToken`, `presignUrl`.
- Produces: `uploadPrivateFile(pathname, data, contentType)`, `createDownloadUrl(pathname, validForMs)`, `deletePrivateFile(pathname)` — used by Task 11 (`/api/queues/process-video`), Task 12 (`/api/jobs/[id]`), Task 13 (`/api/cron/cleanup`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/lib/blob.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const put = vi.fn();
const del = vi.fn();
const issueSignedToken = vi.fn();
const presignUrl = vi.fn();

vi.mock('@vercel/blob', () => ({ put, del, issueSignedToken, presignUrl }));

import { uploadPrivateFile, createDownloadUrl, deletePrivateFile } from '../../lib/blob';

beforeEach(() => {
  put.mockReset();
  del.mockReset();
  issueSignedToken.mockReset();
  presignUrl.mockReset();
});

describe('uploadPrivateFile', () => {
  it('uploads with private access and returns the pathname', async () => {
    put.mockResolvedValue({ pathname: 'jobs/1/output.mp4' });
    const buffer = Buffer.from('data');
    const pathname = await uploadPrivateFile('jobs/1/output.mp4', buffer, 'video/mp4');
    expect(put).toHaveBeenCalledWith('jobs/1/output.mp4', buffer, {
      access: 'private',
      contentType: 'video/mp4',
      addRandomSuffix: false,
    });
    expect(pathname).toBe('jobs/1/output.mp4');
  });
});

describe('createDownloadUrl', () => {
  it('issues a signed token then presigns a url', async () => {
    const issuedToken = { delegationToken: 'signed-token', clientSigningToken: 'x', validUntil: Date.now() + 60_000 };
    issueSignedToken.mockResolvedValue(issuedToken);
    presignUrl.mockResolvedValue({ presignedUrl: 'https://blob.example/signed' });

    const url = await createDownloadUrl('jobs/1/output.mp4', 60_000);

    expect(issueSignedToken).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: 'jobs/1/output.mp4', operations: ['get'] }),
    );
    expect(presignUrl).toHaveBeenCalledWith(
      issuedToken,
      expect.objectContaining({
        operation: 'get',
        pathname: 'jobs/1/output.mp4',
        access: 'private',
      }),
    );
    expect(url).toBe('https://blob.example/signed');
  });
});

describe('deletePrivateFile', () => {
  it('calls del with the pathname', async () => {
    del.mockResolvedValue(undefined);
    await deletePrivateFile('jobs/1/output.mp4');
    expect(del).toHaveBeenCalledWith('jobs/1/output.mp4');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lib/blob.test.ts`
Expected: FAIL with "Cannot find module '../../lib/blob'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// lib/blob.ts
import { put, del, issueSignedToken, presignUrl } from '@vercel/blob';

export async function uploadPrivateFile(
  pathname: string,
  data: Buffer,
  contentType: string,
): Promise<string> {
  const blob = await put(pathname, data, {
    access: 'private',
    contentType,
    addRandomSuffix: false,
  });
  return blob.pathname;
}

export async function createDownloadUrl(pathname: string, validForMs: number): Promise<string> {
  const validUntil = Date.now() + validForMs;
  const token = await issueSignedToken({
    pathname,
    operations: ['get'],
    validUntil,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: 'get',
    pathname,
    access: 'private',
    validUntil,
  });
  return presignedUrl;
}

export async function deletePrivateFile(pathname: string): Promise<void> {
  await del(pathname);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/lib/blob.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/blob.ts tests/lib/blob.test.ts
git commit -m "feat: add private blob upload/signed-url/delete wrapper"
```

---

### Task 10: `/api/info` route — metadata + duration cap check

**Files:**
- Create: `app/api/info/route.ts`
- Test: `tests/api/info.test.ts`

**Interfaces:**
- Consumes: `validateUrl` (Task 4), `validateDurationCap` (Task 4), `createYtdlpSandbox` (Task 6), `getVideoMetadata` (Task 5), `VIDEO_FORMATS`/`AUDIO_FORMATS` (Task 3).
- Produces: `POST /api/info` returning `{ title, durationSeconds, videoFormats, audioFormats }` or a 4xx error body `{ error: string }` — consumed by Task 14 (frontend).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/api/info.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const createYtdlpSandbox = vi.fn();
const getVideoMetadata = vi.fn();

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
    createYtdlpSandbox.mockResolvedValue({});
    getVideoMetadata.mockResolvedValue({ title: 'Cool Video', durationSeconds: 600 });

    const response = await POST(jsonRequest({ url: 'https://youtube.com/watch?v=abc' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.title).toBe('Cool Video');
    expect(body.durationSeconds).toBe(600);
    expect(body.videoFormats.length).toBeGreaterThan(0);
    expect(body.audioFormats.length).toBeGreaterThan(0);
  });

  it('returns 422 when the video exceeds the duration cap', async () => {
    createYtdlpSandbox.mockResolvedValue({});
    getVideoMetadata.mockResolvedValue({ title: 'Long Video', durationSeconds: 999999 });

    const response = await POST(jsonRequest({ url: 'https://youtube.com/watch?v=abc' }));
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('Este vídeo excede o limite de 2 horas suportado pelo serviço.');
  });

  it('returns 422 with a generic message when yt-dlp fails', async () => {
    createYtdlpSandbox.mockResolvedValue({});
    getVideoMetadata.mockRejectedValue(new Error('yt-dlp metadata lookup failed: Unsupported URL'));

    const response = await POST(jsonRequest({ url: 'https://example.com/not-a-video' }));
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('Não conseguimos reconhecer esse link.');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/api/info.test.ts`
Expected: FAIL with "Cannot find module '../../app/api/info/route'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// app/api/info/route.ts
import { validateUrl, validateDurationCap } from '../../../lib/validation';
import { createYtdlpSandbox } from '../../../lib/sandbox';
import { getVideoMetadata } from '../../../lib/ytdlp';
import { VIDEO_FORMATS, AUDIO_FORMATS } from '../../../lib/formats';

export async function POST(request: Request) {
  const body = await request.json();
  const url: string = body.url ?? '';

  const urlCheck = validateUrl(url);
  if (!urlCheck.valid) {
    return Response.json({ error: urlCheck.error }, { status: 400 });
  }

  let metadata;
  try {
    const sandbox = await createYtdlpSandbox();
    metadata = await getVideoMetadata(sandbox, url);
  } catch (error) {
    console.error('info lookup failed', error);
    return Response.json({ error: 'Não conseguimos reconhecer esse link.' }, { status: 422 });
  }

  const capCheck = validateDurationCap(metadata.durationSeconds);
  if (!capCheck.valid) {
    return Response.json({ error: capCheck.error }, { status: 422 });
  }

  return Response.json({
    title: metadata.title,
    durationSeconds: metadata.durationSeconds,
    videoFormats: VIDEO_FORMATS,
    audioFormats: AUDIO_FORMATS,
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/api/info.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add app/api/info/route.ts tests/api/info.test.ts
git commit -m "feat: add /api/info metadata endpoint"
```

---

### Task 11: `/api/jobs` route — validate, rate-limit, create job, enqueue

**Files:**
- Create: `app/api/jobs/route.ts`
- Test: `tests/api/jobs.test.ts`

**Interfaces:**
- Consumes: `getClientIp`/`checkRateLimit` (Task 8), `validateUrl`/`validateTimeRange`/`validateDurationCap` (Task 4), `validateFormatId` (Task 3), `createYtdlpSandbox` (Task 6), `getVideoMetadata` (Task 5), `createJob` (Task 7), `@vercel/queue`'s `send`.
- Produces: `POST /api/jobs` returning `{ jobId }` or 4xx `{ error }` — consumed by Task 14 (frontend); enqueues a message shaped `{ jobId, url, startSeconds, endSeconds, mediaType, formatId }` consumed by Task 12 (`/api/queues/process-video`).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/api/jobs.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const checkRateLimit = vi.fn();
const createYtdlpSandbox = vi.fn();
const getVideoMetadata = vi.fn();
const createJob = vi.fn();
const send = vi.fn();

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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/api/jobs.test.ts`
Expected: FAIL with "Cannot find module '../../app/api/jobs/route'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// app/api/jobs/route.ts
import { getClientIp, checkRateLimit } from '../../../lib/rate-limit';
import { validateUrl, validateTimeRange, validateDurationCap } from '../../../lib/validation';
import { validateFormatId } from '../../../lib/formats';
import { createYtdlpSandbox } from '../../../lib/sandbox';
import { getVideoMetadata } from '../../../lib/ytdlp';
import { createJob } from '../../../lib/db';
import { send } from '@vercel/queue';

interface JobsRequestBody {
  url: string;
  wholeVideo: boolean;
  startSeconds?: number;
  endSeconds?: number;
  mediaType: 'video' | 'audio';
  formatId: string;
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit(ip);
  if (!allowed) {
    return Response.json({ error: 'Muitas requisições. Tente novamente em alguns minutos.' }, { status: 429 });
  }

  const body: JobsRequestBody = await request.json();

  const urlCheck = validateUrl(body.url);
  if (!urlCheck.valid) {
    return Response.json({ error: urlCheck.error }, { status: 400 });
  }

  const formatCheck = validateFormatId(body.mediaType, body.formatId);
  if (!formatCheck.valid) {
    return Response.json({ error: formatCheck.error }, { status: 400 });
  }

  if (!body.wholeVideo) {
    if (body.startSeconds === undefined || body.endSeconds === undefined) {
      return Response.json(
        { error: 'Informe tempo de início e fim, ou marque vídeo inteiro.' },
        { status: 400 },
      );
    }
    if (body.endSeconds <= body.startSeconds) {
      return Response.json(
        { error: 'Tempo de fim deve ser maior que o tempo de início.' },
        { status: 400 },
      );
    }
  }

  let metadata;
  try {
    const sandbox = await createYtdlpSandbox();
    metadata = await getVideoMetadata(sandbox, body.url);
  } catch (error) {
    console.error('job submission metadata lookup failed', error);
    return Response.json({ error: 'Não conseguimos reconhecer esse link.' }, { status: 422 });
  }

  const capCheck = validateDurationCap(metadata.durationSeconds);
  if (!capCheck.valid) {
    return Response.json({ error: capCheck.error }, { status: 422 });
  }

  if (!body.wholeVideo) {
    const rangeCheck = validateTimeRange(body.startSeconds!, body.endSeconds!, metadata.durationSeconds);
    if (!rangeCheck.valid) {
      return Response.json({ error: rangeCheck.error }, { status: 400 });
    }
  }

  const job = await createJob({
    url: body.url,
    startSeconds: body.wholeVideo ? undefined : body.startSeconds,
    endSeconds: body.wholeVideo ? undefined : body.endSeconds,
    mediaType: body.mediaType,
    formatId: body.formatId,
  });

  await send('video-jobs', {
    jobId: job.id,
    url: body.url,
    startSeconds: body.wholeVideo ? undefined : body.startSeconds,
    endSeconds: body.wholeVideo ? undefined : body.endSeconds,
    mediaType: body.mediaType,
    formatId: body.formatId,
  });

  return Response.json({ jobId: job.id });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/api/jobs.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add app/api/jobs/route.ts tests/api/jobs.test.ts
git commit -m "feat: add /api/jobs submission endpoint"
```

---

### Task 12: Queue consumer — `/api/queues/process-video`

**Files:**
- Create: `app/api/queues/process-video/route.ts`
- Test: `tests/api/queues.process-video.test.ts`

**Interfaces:**
- Consumes: `@vercel/queue`'s `handleCallback`, `createYtdlpSandbox` (Task 6), `downloadMedia` (Task 5), `uploadPrivateFile` (Task 9), `getJob`/`updateJobStatus` (Task 7).
- Produces: exports `POST` (the `handleCallback`-wrapped handler) that Vercel's queue infrastructure invokes; on success sets job status to `ready` with `blobPathname`/`expiresAt`; on failure sets `error` with a generic `errorMessage`.

- [ ] **Step 1: Write the failing test**

```typescript
// tests/api/queues.process-video.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const createYtdlpSandbox = vi.fn();
const downloadMedia = vi.fn();
const uploadPrivateFile = vi.fn();
const getJob = vi.fn();
const updateJobStatus = vi.fn();

let capturedHandler: any;
const handleCallback = vi.fn((handler: any) => {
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
  createYtdlpSandbox.mockReset().mockResolvedValue({});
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/api/queues.process-video.test.ts`
Expected: FAIL with "Cannot find module '../../app/api/queues/process-video/route'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// app/api/queues/process-video/route.ts
import { handleCallback } from '@vercel/queue';
import { createYtdlpSandbox } from '../../../../lib/sandbox';
import { downloadMedia } from '../../../../lib/ytdlp';
import { uploadPrivateFile } from '../../../../lib/blob';
import { getJob, updateJobStatus } from '../../../../lib/db';

const DOWNLOAD_URL_TTL_MS = 60 * 60 * 1000;

interface VideoJobMessage {
  jobId: string;
  url: string;
  startSeconds?: number;
  endSeconds?: number;
  mediaType: 'video' | 'audio';
  formatId: string;
}

const callbackHandler = handleCallback(async (message: VideoJobMessage) => {
  const job = await getJob(message.jobId);
  if (!job || job.status === 'ready' || job.status === 'error') {
    return;
  }

  await updateJobStatus(message.jobId, 'processing');

  try {
    const sandbox = await createYtdlpSandbox();
    const result = await downloadMedia(sandbox, {
      url: message.url,
      mediaType: message.mediaType,
      formatId: message.formatId,
      startSeconds: message.startSeconds,
      endSeconds: message.endSeconds,
    });

    const pathname = `jobs/${message.jobId}/output.${result.extension}`;
    await uploadPrivateFile(pathname, result.buffer, result.contentType);

    await updateJobStatus(message.jobId, 'ready', {
      blobPathname: pathname,
      expiresAt: new Date(Date.now() + DOWNLOAD_URL_TTL_MS),
    });
  } catch (error) {
    console.error(`job ${message.jobId} processing failed`, error);
    await updateJobStatus(message.jobId, 'error', {
      errorMessage: 'Não foi possível processar este vídeo.',
    });
  }
});

export async function POST(request: Request) {
  return callbackHandler(request);
}
```

**Note:** `handleCallback(...)` returns a function typed to accept `Request | { request: Request }` — exporting it directly as `POST` fails Next.js's App Router build-time type check (`ParamCheck<Request | NextRequest>`), a check `tsc --noEmit` does not catch (only `next build` does). Wrapping it in a real `async function POST(request: Request)` that calls the handler with the bare `request` avoids this.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/api/queues.process-video.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add app/api/queues/process-video/route.ts tests/api/queues.process-video.test.ts
git commit -m "feat: add queue consumer that processes video jobs"
```

---

### Task 13: `/api/jobs/[id]` route — status polling + signed download URL

**Files:**
- Create: `app/api/jobs/[id]/route.ts`
- Test: `tests/api/jobs.id.test.ts`

**Interfaces:**
- Consumes: `getJob` (Task 7), `createDownloadUrl` (Task 9).
- Produces: `GET /api/jobs/:id` returning `{ status, downloadUrl?, expiresAt?, errorMessage? }` — consumed by Task 14 (frontend polling).

- [ ] **Step 1: Write the failing test**

```typescript
// tests/api/jobs.id.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getJob = vi.fn();
const createDownloadUrl = vi.fn();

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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/api/jobs.id.test.ts`
Expected: FAIL with "Cannot find module '../../app/api/jobs/[id]/route'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// app/api/jobs/[id]/route.ts
import { getJob } from '../../../../lib/db';
import { createDownloadUrl } from '../../../../lib/blob';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) {
    return Response.json({ error: 'Job não encontrado.' }, { status: 404 });
  }

  if (job.status === 'error') {
    return Response.json({ status: 'error', errorMessage: job.errorMessage });
  }

  if (job.status === 'ready') {
    const expired = job.expiresAt !== null && new Date(job.expiresAt).getTime() < Date.now();
    if (expired) {
      return Response.json({ status: 'expired' });
    }
    const remainingMs = new Date(job.expiresAt!).getTime() - Date.now();
    const downloadUrl = await createDownloadUrl(job.blobPathname!, remainingMs);
    return Response.json({ status: 'ready', downloadUrl, expiresAt: job.expiresAt });
  }

  return Response.json({ status: job.status });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/api/jobs.id.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add "app/api/jobs/[id]/route.ts" tests/api/jobs.id.test.ts
git commit -m "feat: add job status polling endpoint with signed download url"
```

---

### Task 14: Cron cleanup — `/api/cron/cleanup`

**Files:**
- Create: `app/api/cron/cleanup/route.ts`
- Test: `tests/api/cron.cleanup.test.ts`
- Modify: `vercel.json` (created in this task)

**Interfaces:**
- Consumes: `listExpiredJobs`/`updateJobStatus` (Task 7), `deletePrivateFile` (Task 9).
- Produces: `GET /api/cron/cleanup` returning `{ cleaned: number }`, invoked by Vercel Cron per `vercel.json`.

- [ ] **Step 1: Write the failing test**

```typescript
// tests/api/cron.cleanup.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const listExpiredJobs = vi.fn();
const updateJobStatus = vi.fn();
const deletePrivateFile = vi.fn();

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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/api/cron.cleanup.test.ts`
Expected: FAIL with "Cannot find module '../../app/api/cron/cleanup/route'"

- [ ] **Step 3: Write minimal implementation**

```typescript
// app/api/cron/cleanup/route.ts
import { listExpiredJobs, updateJobStatus } from '../../../../lib/db';
import { deletePrivateFile } from '../../../../lib/blob';

export async function GET() {
  const expiredJobs = await listExpiredJobs(new Date());

  for (const job of expiredJobs) {
    await deletePrivateFile(job.blobPathname!);
    await updateJobStatus(job.id, 'expired', { blobPathname: null });
  }

  return Response.json({ cleaned: expiredJobs.length });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/api/cron.cleanup.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 5: Write `vercel.json` wiring the queue trigger and cron**

```json
{
  "functions": {
    "app/api/queues/process-video/route.ts": {
      "experimentalTriggers": [
        { "type": "queue/v2beta", "topic": "video-jobs" }
      ]
    }
  },
  "crons": [
    { "path": "/api/cron/cleanup", "schedule": "*/5 * * * *" }
  ]
}
```

- [ ] **Step 6: Verify `vercel.json` is valid JSON**

Run: `node -e "JSON.parse(require('fs').readFileSync('vercel.json', 'utf8')); console.log('valid')"`
Expected: `valid`

- [ ] **Step 7: Commit**

```bash
git add app/api/cron/cleanup/route.ts tests/api/cron.cleanup.test.ts vercel.json
git commit -m "feat: add cron cleanup for expired blobs and queue/cron config"
```

---

### Task 15: Frontend form + polling UI (`app/page.tsx`)

**Files:**
- Create: `app/page.tsx`
- Test: `tests/app/page.test.tsx`

**Interfaces:**
- Consumes: `POST /api/info` (Task 10), `POST /api/jobs` (Task 11), `GET /api/jobs/:id` (Task 13).
- Produces: the only user-facing page for this MVP. Includes the ad slot placeholder, the mandatory rights-confirmation checkbox, and the takedown-request contact link required by the spec's legal/abuse section.

- [ ] **Step 1: Write the failing test**

```typescript
// tests/app/page.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Page from '../../app/page';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        title: 'Video',
        durationSeconds: 120,
        videoFormats: [{ id: 'video-720p', label: '720p (MP4)' }],
        audioFormats: [{ id: 'audio-mp3', label: 'MP3' }],
      }),
    }),
  );
});

describe('Page', () => {
  it('renders the link field, time fields, media type choice, ad slot, terms checkbox, and report contact', () => {
    render(<Page />);
    expect(screen.getByLabelText(/link/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/tempo de início/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/tempo de fim/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/vídeo inteiro/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /vídeo/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /áudio/i })).toBeInTheDocument();
    expect(screen.getByTestId('ad-slot')).toBeInTheDocument();
    expect(screen.getByLabelText(/confirmo que tenho direito/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /denunciar|remoção/i })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:'),
    );
  });

  it('disables the time range fields when "vídeo inteiro" is checked', async () => {
    const user = userEvent.setup();
    render(<Page />);
    const wholeVideoCheckbox = screen.getByLabelText(/vídeo inteiro/i);
    await user.click(wholeVideoCheckbox);
    expect(screen.getByLabelText(/tempo de início/i)).toBeDisabled();
    expect(screen.getByLabelText(/tempo de fim/i)).toBeDisabled();
  });

  it('blocks submission with an error when the terms checkbox is not checked', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: /baixar/i }));
    expect(
      screen.getByText(/confirme que tem direito sobre o conteúdo/i),
    ).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith(
      '/api/jobs',
      expect.anything(),
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/app/page.test.tsx`
Expected: FAIL — install `@testing-library/user-event` first if missing (`npm install -D @testing-library/user-event`), then FAIL with "Cannot find module '../../app/page'" or assertion failures against the scaffolded default page.

- [ ] **Step 3: Write minimal implementation**

```typescript
// app/page.tsx
'use client';

import { useState } from 'react';

interface FormatOption {
  id: string;
  label: string;
}

interface InfoResponse {
  title: string;
  durationSeconds: number;
  videoFormats: FormatOption[];
  audioFormats: FormatOption[];
}

interface JobStatusResponse {
  status: 'queued' | 'processing' | 'ready' | 'error' | 'expired';
  downloadUrl?: string;
  errorMessage?: string;
}

export default function Page() {
  const [url, setUrl] = useState('');
  const [wholeVideo, setWholeVideo] = useState(false);
  const [startSeconds, setStartSeconds] = useState(0);
  const [endSeconds, setEndSeconds] = useState(0);
  const [mediaType, setMediaType] = useState<'video' | 'audio'>('video');
  const [formatId, setFormatId] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [info, setInfo] = useState<InfoResponse | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function lookupInfo() {
    setError(null);
    const response = await fetch('/api/info', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setInfo(body);
  }

  async function submitJob() {
    setError(null);
    if (!acceptedTerms) {
      setError('Confirme que tem direito sobre o conteúdo antes de continuar.');
      return;
    }
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, wholeVideo, startSeconds, endSeconds, mediaType, formatId }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    pollJobStatus(body.jobId);
  }

  function pollJobStatus(jobId: string) {
    const interval = setInterval(async () => {
      const response = await fetch(`/api/jobs/${jobId}`);
      const body: JobStatusResponse = await response.json();
      setJobStatus(body);
      if (body.status === 'ready' || body.status === 'error' || body.status === 'expired') {
        clearInterval(interval);
      }
    }, 2000);
  }

  const formats = mediaType === 'video' ? info?.videoFormats ?? [] : info?.audioFormats ?? [];

  return (
    <main>
      <div data-testid="ad-slot">Anúncio</div>

      <label htmlFor="url">Link</label>
      <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={lookupInfo} />

      <label htmlFor="wholeVideo">Vídeo inteiro</label>
      <input
        id="wholeVideo"
        type="checkbox"
        checked={wholeVideo}
        onChange={(e) => setWholeVideo(e.target.checked)}
      />

      <label htmlFor="startSeconds">Tempo de início</label>
      <input
        id="startSeconds"
        type="number"
        disabled={wholeVideo}
        value={startSeconds}
        onChange={(e) => setStartSeconds(Number(e.target.value))}
      />

      <label htmlFor="endSeconds">Tempo de fim</label>
      <input
        id="endSeconds"
        type="number"
        disabled={wholeVideo}
        value={endSeconds}
        onChange={(e) => setEndSeconds(Number(e.target.value))}
      />

      <label>
        <input
          type="radio"
          name="mediaType"
          value="video"
          checked={mediaType === 'video'}
          onChange={() => setMediaType('video')}
        />
        Vídeo
      </label>
      <label>
        <input
          type="radio"
          name="mediaType"
          value="audio"
          checked={mediaType === 'audio'}
          onChange={() => setMediaType('audio')}
        />
        Áudio
      </label>

      <select value={formatId} onChange={(e) => setFormatId(e.target.value)}>
        <option value="">Selecione um formato</option>
        {formats.map((format) => (
          <option key={format.id} value={format.id}>
            {format.label}
          </option>
        ))}
      </select>

      <label htmlFor="acceptedTerms">
        <input
          id="acceptedTerms"
          type="checkbox"
          checked={acceptedTerms}
          onChange={(e) => setAcceptedTerms(e.target.checked)}
        />
        Confirmo que tenho direito de baixar este conteúdo
      </label>

      <button onClick={submitJob}>Baixar</button>

      {error && <p role="alert">{error}</p>}
      {jobStatus?.status === 'ready' && jobStatus.downloadUrl && (
        <a href={jobStatus.downloadUrl}>Baixar arquivo</a>
      )}
      {jobStatus?.status === 'error' && <p role="alert">{jobStatus.errorMessage}</p>}
      {jobStatus?.status === 'expired' && <p role="alert">Link expirado, gere novamente.</p>}

      <footer>
        <a href="mailto:contato@exemplo.com?subject=Denúncia%20de%20conteúdo">
          Denunciar conteúdo / solicitar remoção
        </a>
      </footer>
    </main>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/app/page.test.tsx`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add app/page.tsx tests/app/page.test.tsx package.json package-lock.json
git commit -m "feat: add form + polling UI on the home page"
```

---

### Task 16: Full suite check

**Files:** none (verification task)

- [ ] **Step 1: Run the entire test suite**

Run: `npm test`
Expected: All test files pass (smoke, lib/time, lib/formats, lib/validation, lib/ytdlp, lib/sandbox, lib/db, lib/rate-limit, lib/blob, api/info, api/jobs, api/queues.process-video, api/jobs.id, api/cron.cleanup, app/page)

- [ ] **Step 2: Run the production build**

Run: `npm run build`
Expected: build succeeds with no type errors

- [ ] **Step 3: Commit** (only if the build step required fixes)

```bash
git add -A
git commit -m "fix: resolve build issues found in full suite check"
```

---

## Deployment notes (manual, after this plan is implemented)

1. Complete the Prerequisites section above (Neon DB, private Blob store) if not already done.
2. Run the SQL in `db/schema.sql` against the Neon database (e.g. via `psql "$DATABASE_URL" -f db/schema.sql` or the Neon SQL editor).
3. `vercel deploy` (preview) to confirm the queue trigger and cron register correctly; check `vercel.json`'s `experimentalTriggers` syntax against current docs at deploy time, since it's marked experimental and may have changed.
4. `vercel deploy --prod` once verified.
