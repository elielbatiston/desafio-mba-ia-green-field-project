/** The smallest size S3 accepts for a part that is not the last one. */
export const MIN_PART_BYTES = 5 * 1024 * 1024;

/** Sends a part to a signed URL, as the client does, and returns its `ETag`. */
export async function putPart(url: string, body: Buffer): Promise<string> {
  const response = await fetch(url, {
    method: 'PUT',
    body: new Uint8Array(body),
  });
  expect(response.status).toBe(200);
  return response.headers.get('etag')!;
}
