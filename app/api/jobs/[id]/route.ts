import { getJob } from '../../../../lib/db';
import { createDownloadUrl } from '../../../../lib/blob';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  try {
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
  } catch (error) {
    console.error(`job status lookup failed for ${id}`, error);
    return Response.json(
      { error: 'Não foi possível consultar o status do job.' },
      { status: 500 },
    );
  }
}
