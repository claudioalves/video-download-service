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
