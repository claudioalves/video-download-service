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

  let body: JobsRequestBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Requisição inválida.' }, { status: 400 });
  }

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
