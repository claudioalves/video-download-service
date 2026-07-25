import { put, del, issueSignedToken, presignUrl } from '@vercel/blob';

export async function uploadPrivateFile(
  pathname: string,
  data: Buffer,
  contentType: string,
): Promise<string> {
  const blob = await put(pathname, data, {
    access: 'private',
    contentType,
    addRandomSuffix: false,
  });
  return blob.pathname;
}

export async function createDownloadUrl(pathname: string, validForMs: number): Promise<string> {
  const validUntil = Date.now() + validForMs;
  const token = await issueSignedToken({
    pathname,
    operations: ['get'],
    validUntil,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: 'get',
    pathname,
    access: 'private',
    validUntil,
  });
  return presignedUrl;
}

export async function deletePrivateFile(pathname: string): Promise<void> {
  await del(pathname);
}
