import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createMediaStore,
  generateMedia,
  H264,
  rotate90,
  TEST_TONE,
  testPicture,
} from '../test/media-fixtures';
import { isAcceptedFormat } from './accepted-formats';
import { MediaProbeService, UnreadableMediaError } from './media-probe.service';

const AAC = ['-c:a', 'aac', '-shortest'];
const VP9_OPUS = ['-c:v', 'libvpx-vp9', '-c:a', 'libopus', '-shortest'];

describe('MediaProbeService (integration)', () => {
  const service = new MediaProbeService();
  let store: Awaited<ReturnType<typeof createMediaStore>>;
  let mp4: Buffer;
  let webm: Buffer;

  const probe = async (body: Buffer) => service.probe(await store.urlFor(body));

  beforeAll(async () => {
    store = await createMediaStore('streamtube-test-media-probe');
    [mp4, webm] = await Promise.all([
      generateMedia('a.mp4', [...testPicture(), ...TEST_TONE, ...H264, ...AAC]),
      generateMedia('a.webm', [...testPicture(), ...TEST_TONE, ...VP9_OPUS]),
    ]);
  }, 60000);

  afterAll(async () => {
    await store.close();
  });

  it('should read an MP4 with H.264 and AAC', async () => {
    const info = await probe(mp4);

    expect(info).toEqual({
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 320,
      height: 240,
      durationSeconds: expect.closeTo(1, 1) as number,
    });
    expect(isAcceptedFormat(info)).toBe(true);
  });

  it('should tell WebM from the same content in Matroska', async () => {
    const mkv = await generateMedia('a.mkv', ['-i', webm, '-c', 'copy']);

    const fromWebm = await probe(webm);
    const fromMkv = await probe(mkv);

    expect(fromWebm).toMatchObject({
      container: 'webm',
      videoCodec: 'vp9',
      audioCodec: 'opus',
    });
    expect(fromMkv.container).toBe('matroska');
    expect(isAcceptedFormat(fromWebm)).toBe(true);
    expect(isAcceptedFormat(fromMkv)).toBe(false);
  });

  it('should accept an MP4 without audio', async () => {
    const silent = await generateMedia('s.mp4', [...testPicture(), ...H264]);

    const info = await probe(silent);

    expect(info.audioCodec).toBeNull();
    expect(isAcceptedFormat(info)).toBe(true);
  });

  it.each([
    ['a MOV file', 'a.mov', H264, 'mov', 'h264'],
    ['an MP4 with HEVC', 'h.mp4', ['-c:v', 'libx265'], 'mp4', 'hevc'],
  ])('should classify %s as not accepted', async (_, name, codec, ...found) => {
    const info = await probe(
      await generateMedia(name, [...testPicture(), ...codec]),
    );

    expect([info.container, info.videoCodec]).toEqual(found);
    expect(isAcceptedFormat(info)).toBe(false);
  });

  it('should report a video recorded upright as taller than wide', async () => {
    await expect(probe(await rotate90(mp4))).resolves.toMatchObject({
      width: 240,
      height: 320,
    });
  });

  it('should apply the pixel aspect ratio to the width', async () => {
    const wide = await generateMedia('w.mp4', [
      ...testPicture(),
      ...['-vf', 'setsar=2'],
      ...H264,
    ]);

    await expect(probe(wide)).resolves.toMatchObject({
      width: 640,
      height: 240,
    });
  });

  it('should ignore embedded cover art', async () => {
    const cover = await generateMedia('c.png', [
      ...['-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1'],
    ]);
    const covered = await generateMedia('c.mp4', [
      ...['-i', mp4, '-i', cover, '-map', '0', '-map', '1', '-c', 'copy'],
      ...['-disposition:v:1', 'attached_pic'],
    ]);

    await expect(probe(covered)).resolves.toMatchObject({
      videoCodec: 'h264',
      width: 320,
    });
  });

  it('should reject content that is not media', async () => {
    await expect(probe(Buffer.from('not a video'))).rejects.toThrow(
      UnreadableMediaError,
    );
  });

  it('should keep the signature out of the error of a missing file', async () => {
    const url = new URL(await store.urlFor(mp4));
    url.pathname += '-missing';

    const error = await service.probe(url.href).catch((e: Error) => e);

    expect(error).not.toBeInstanceOf(UnreadableMediaError);
    expect((error as Error).message).toContain('-missing');
    expect((error as Error).message).not.toContain('X-Amz-');
  });

  it('should keep the signature out of an error longer than what is kept', async () => {
    // Long enough for the start of the URL to fall outside the kept text
    const url = `${await store.urlFor(mp4)}&pad=${'a'.repeat(3000)}&tail=secret`;

    const error = await service.probe(url).catch((e: Error) => e);

    expect((error as Error).message).not.toContain('secret');
  });

  it('should refuse to read anything but HTTP', async () => {
    await expect(service.probe('file:///etc/hostname')).rejects.toThrow(
      "Protocol 'file' not on whitelist",
    );
  });

  it('should stop the process when the signal aborts', async () => {
    // Accepts the request and never answers
    const server = createServer(() => undefined);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;

    await expect(
      service.probe(`http://127.0.0.1:${port}/video`, AbortSignal.timeout(500)),
    ).rejects.toMatchObject({ name: 'AbortError' });

    server.closeAllConnections();
    server.close();
  });
});
