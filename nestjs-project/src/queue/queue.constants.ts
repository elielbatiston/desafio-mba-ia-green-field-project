import type { Queue } from 'pg-boss';

export const QUEUE_SCHEMA = Symbol('QUEUE_SCHEMA');
export const DEFAULT_QUEUE_SCHEMA = 'pgboss';

export const QUEUES = {
  VIDEO_PROCESSING: 'video-processing',
  VIDEO_PROCESSING_DLQ: 'video-processing-dlq',
  VIDEO_UPLOAD_CLEANUP: 'video-upload-cleanup',
} as const;

/** The longest one processing attempt may run. */
export const VIDEO_PROCESSING_EXPIRE_SECONDS = 30 * 60;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

interface VideoJob {
  video_id: string;
}

/** What producers send to, and consumers receive from, each queue. */
export interface QueuePayloads {
  [QUEUES.VIDEO_PROCESSING]: VideoJob;
  [QUEUES.VIDEO_PROCESSING_DLQ]: VideoJob;
  [QUEUES.VIDEO_UPLOAD_CLEANUP]: Record<string, never>;
}

/** In creation order: a dead letter queue must exist before the queue using it. */
export const QUEUE_DEFINITIONS: ReadonlyArray<
  Omit<Queue, 'name' | 'policy' | 'partition'> & { name: QueueName }
> = [
  {
    name: QUEUES.VIDEO_PROCESSING_DLQ,
    // Spaced out to outlast a storage outage
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
  },
  {
    name: QUEUES.VIDEO_PROCESSING,
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: VIDEO_PROCESSING_EXPIRE_SECONDS,
    heartbeatSeconds: 60,
    deadLetter: QUEUES.VIDEO_PROCESSING_DLQ,
  },
  { name: QUEUES.VIDEO_UPLOAD_CLEANUP },
];
