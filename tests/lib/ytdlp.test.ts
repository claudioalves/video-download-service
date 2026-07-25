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
