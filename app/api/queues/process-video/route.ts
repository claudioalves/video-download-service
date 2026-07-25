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
    let result;
    try {
      result = await downloadMedia(sandbox, {
        url: message.url,
        mediaType: message.mediaType,
        formatId: message.formatId,
        startSeconds: message.startSeconds,
        endSeconds: message.endSeconds,
      });
    } finally {
      try {
        await sandbox.stop();
      } catch (stopError) {
        console.error('failed to stop sandbox', stopError);
      }
    }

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
