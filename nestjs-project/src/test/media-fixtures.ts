import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { StorageService } from '../storage/storage.service';
import { createS3Client } from '../storage/create-s3-client';
import { createTestBucket } from './create-videos-testing-module';

const run = promisify(execFile);

/** One second of test pattern, to be used as ffmpeg input. */
export const testPicture = (size = '320x240') => [
  '-f',
  'lavfi',
  '-i',
  `testsrc=size=${size}:rate=10:duration=1`,
];
export const TEST_TONE = ['-f', 'lavfi', '-i', 'sine=duration=1'];
export const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];

/** Runs ffmpeg and returns the file it wrote; `inputs` may be buffers. */
export async function generateMedia(
  filename: string,
  args: (string | Buffer)[],
): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'media-'));
  try {
    const resolved = await Promise.all(
      args.map(async (arg, index) => {
        if (typeof arg === 'string') return arg;
        const path = join(dir, `input-${index}`);
        await writeFile(path, arg);
        return path;
      }),
    );
    const output = join(dir, filename);
    await run('ffmpeg', ['-v', 'error', ...resolved, output]);
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The same video marked as recorded with the camera turned 90 degrees. */
export function rotate90(video: Buffer): Promise<Buffer> {
  return generateMedia('rotated.mp4', [
    ...['-i', video, '-c', 'copy'],
    ...['-metadata:s:v:0', 'rotate=90'],
  ]);
}

/** Stores media in a test bucket and signs URLs the tools can read. */
export async function createMediaStore(bucket: string) {
  const config = await createTestBucket(bucket);
  const internal = createS3Client(config, config.endpoint);
  const storage = new StorageService(internal, internal, config);
  const keys: string[] = [];

  return {
    async urlFor(body: Buffer): Promise<string> {
      const key = `media/${randomUUID()}`;
      keys.push(key);
      await storage.putObject(key, body, 'application/octet-stream');
      const { url } = await storage.signGetUrl(key, {
        expiresInSeconds: 600,
        audience: 'internal',
      });
      return url;
    },
    async close(): Promise<void> {
      await Promise.all(keys.map((key) => storage.deleteObject(key)));
      internal.destroy();
    },
  };
}
