import {
  createMediaStore,
  generateMedia,
  H264,
  rotate90,
  testPicture,
} from '../test/media-fixtures';
import { MediaProbeService } from './media-probe.service';
import { ThumbnailService } from './thumbnail.service';

describe('ThumbnailService (integration)', () => {
  const service = new ThumbnailService();
  const probe = new MediaProbeService();
  let store: Awaited<ReturnType<typeof createMediaStore>>;
  /** A 320x240 video of one second. */
  let video: Buffer;

  /** Dimensions of the thumbnail, read back with ffprobe. */
  const thumbnailOf = async (video: Buffer, duration: number | null) => {
    const image = await service.extract(await store.urlFor(video), duration);
    // JPEG start-of-image marker
    expect(image.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    const { width, height } = await probe.probe(await store.urlFor(image));
    return { width, height };
  };

  const encode = (size?: string) =>
    generateMedia('v.mp4', [...testPicture(size), ...H264]);

  beforeAll(async () => {
    store = await createMediaStore('streamtube-test-thumbnails');
    video = await encode();
  });

  afterAll(async () => {
    await store.close();
  });

  it('should extract a frame of a 1 second video without upscaling', async () => {
    await expect(thumbnailOf(video, 1)).resolves.toEqual({
      width: 320,
      height: 240,
    });
  });

  it('should limit the width to 1280 pixels', async () => {
    await expect(thumbnailOf(await encode('1920x1080'), 1)).resolves.toEqual({
      width: 1280,
      height: 720,
    });
  });

  it('should keep the orientation of an upright video', async () => {
    await expect(thumbnailOf(await rotate90(video), 1)).resolves.toEqual({
      width: 240,
      height: 320,
    });
  });

  it('should fall back to the first frame when the position has none', async () => {
    await expect(thumbnailOf(video, 3600)).resolves.toEqual({
      width: 320,
      height: 240,
    });
  });

  it('should extract a frame when the duration is unknown', async () => {
    await expect(thumbnailOf(video, null)).resolves.toEqual({
      width: 320,
      height: 240,
    });
  });
});
