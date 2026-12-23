/** The multipart upload was already completed, aborted or expired. */
export class UploadNotFoundError extends Error {
  constructor(key: string, options?: ErrorOptions) {
    super(`Multipart upload not found for "${key}"`, options);
    this.name = 'UploadNotFoundError';
  }
}
