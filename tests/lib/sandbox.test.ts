import { describe, it, expect, vi, beforeEach } from 'vitest';

const { runCommand, mockSandbox } = vi.hoisted(() => {
  const runCommand = vi.fn();
  return { runCommand, mockSandbox: { runCommand } };
});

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
