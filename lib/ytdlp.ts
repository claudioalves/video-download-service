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
