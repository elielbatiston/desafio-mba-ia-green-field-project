export const UPLOAD_PART_SIZE_BYTES = 64 * 1024 * 1024;
export const UPLOAD_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_PUBLIC_ID_ATTEMPTS = 5;

export const ACCEPTED_CONTENT_TYPES = ['video/mp4', 'video/webm'] as const;
export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 ** 3;
export const MAX_FILENAME_LENGTH = 255;
export const MAX_SIGNED_PARTS_PER_REQUEST = 100;
export const MAX_COMPLETED_PARTS = 10_000;
