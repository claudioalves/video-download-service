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
