import { Injectable } from '@nestjs/common';
import { runMediaTool } from './ffmpeg-runner';

const POSITION_RATIO = 0.1;
const MAX_POSITION_SECONDS = 10;
const MAX_WIDTH = 1280;
/** Square pixels first, then the width limit; never upscales. */
const SCALE_FILTER = `scale=iw*sar:ih,setsar=1,scale='min(${MAX_WIDTH},iw)':-2`;

@Injectable()
export class ThumbnailService {
  /** Returns a JPEG of one frame, read over HTTP. */
  async extract(
    url: string,
    durationSeconds: number | null,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const position = Math.min(
      (durationSeconds ?? 0) * POSITION_RATIO,
      MAX_POSITION_SECONDS,
    );
    let image = await this.frameAt(url, position, signal);
    // The video track may be shorter than the duration of the file
    if (image.length === 0 && position > 0) {
      image = await this.frameAt(url, 0, signal);
    }
    if (image.length === 0) throw new Error('No frame could be extracted');
    return image;
  }

  private frameAt(
    url: string,
    seconds: number,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    return runMediaTool(
      'ffmpeg',
      [
        // Seeking before `-i` jumps to the position instead of decoding up to it
        ...['-ss', seconds.toFixed(3), '-i', url],
        // `V` is a video stream that is not cover art
        ...['-map', '0:V:0', '-frames:v', '1', '-vf', SCALE_FILTER],
        ...['-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', 'pipe:1'],
      ],
      signal,
    );
  }
}
