import { listExpiredJobs, updateJobStatus } from '../../../../lib/db';
import { deletePrivateFile } from '../../../../lib/blob';

export async function GET() {
  const expiredJobs = await listExpiredJobs(new Date());

  let cleaned = 0;
  for (const job of expiredJobs) {
    try {
      await deletePrivateFile(job.blobPathname!);
      await updateJobStatus(job.id, 'expired', { blobPathname: null });
      cleaned += 1;
    } catch (error) {
      console.error(`cleanup failed for job ${job.id}`, error);
    }
  }

  return Response.json({ cleaned });
}
