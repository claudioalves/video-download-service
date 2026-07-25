import { validateUrl, validateDurationCap } from '../../../lib/validation';
import { createYtdlpSandbox } from '../../../lib/sandbox';
import { getVideoMetadata } from '../../../lib/ytdlp';
import { VIDEO_FORMATS, AUDIO_FORMATS } from '../../../lib/formats';

export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Requisição inválida.' }, { status: 400 });
  }
  const url: string = body?.url ?? '';

  const urlCheck = validateUrl(url);
  if (!urlCheck.valid) {
    return Response.json({ error: urlCheck.error }, { status: 400 });
  }

  let metadata;
  try {
    const sandbox = await createYtdlpSandbox();
    try {
      metadata = await getVideoMetadata(sandbox, url);
    } finally {
      try {
        await sandbox.stop();
      } catch (stopError) {
        console.error('failed to stop sandbox', stopError);
      }
    }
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
    videoFormats: VIDEO_FORMATS.map(({ id, label }) => ({ id, label })),
    audioFormats: AUDIO_FORMATS.map(({ id, label }) => ({ id, label })),
  });
}
