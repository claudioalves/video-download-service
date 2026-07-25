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
