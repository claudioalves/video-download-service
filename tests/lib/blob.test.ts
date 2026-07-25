import { describe, it, expect, vi, beforeEach } from 'vitest';

const { put, del, issueSignedToken, presignUrl } = vi.hoisted(() => ({
  put: vi.fn(),
  del: vi.fn(),
  issueSignedToken: vi.fn(),
  presignUrl: vi.fn(),
}));

vi.mock('@vercel/blob', () => ({ put, del, issueSignedToken, presignUrl }));

import { uploadPrivateFile, createDownloadUrl, deletePrivateFile } from '../../lib/blob';

beforeEach(() => {
  put.mockReset();
  del.mockReset();
  issueSignedToken.mockReset();
  presignUrl.mockReset();
});

describe('uploadPrivateFile', () => {
  it('uploads with private access and returns the pathname', async () => {
    put.mockResolvedValue({ pathname: 'jobs/1/output.mp4' });
    const buffer = Buffer.from('data');
    const pathname = await uploadPrivateFile('jobs/1/output.mp4', buffer, 'video/mp4');
    expect(put).toHaveBeenCalledWith('jobs/1/output.mp4', buffer, {
      access: 'private',
      contentType: 'video/mp4',
      addRandomSuffix: false,
    });
    expect(pathname).toBe('jobs/1/output.mp4');
  });
});

describe('createDownloadUrl', () => {
  it('issues a signed token then presigns a url', async () => {
    const issuedToken = {
      delegationToken: 'delegation-token',
      clientSigningToken: 'client-signing-token',
      validUntil: Date.now() + 60_000,
    };
    issueSignedToken.mockResolvedValue(issuedToken);
    presignUrl.mockResolvedValue({ presignedUrl: 'https://blob.example/signed' });

    const url = await createDownloadUrl('jobs/1/output.mp4', 60_000);

    expect(issueSignedToken).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: 'jobs/1/output.mp4', operations: ['get'] }),
    );
    expect(presignUrl).toHaveBeenCalledWith(
      issuedToken,
      expect.objectContaining({
        operation: 'get',
        pathname: 'jobs/1/output.mp4',
        access: 'private',
      }),
    );
    expect(url).toBe('https://blob.example/signed');
  });
});

describe('deletePrivateFile', () => {
  it('calls del with the pathname', async () => {
    del.mockResolvedValue(undefined);
    await deletePrivateFile('jobs/1/output.mp4');
    expect(del).toHaveBeenCalledWith('jobs/1/output.mp4');
  });
});
