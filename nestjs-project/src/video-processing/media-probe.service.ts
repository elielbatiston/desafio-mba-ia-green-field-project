import { Injectable } from '@nestjs/common';
import type { MediaFormat } from './accepted-formats';
import { MediaToolError, runMediaTool } from './ffmpeg-runner';

export interface MediaInfo extends MediaFormat {
  durationSeconds: number | null;
  /** As displayed: rotation and pixel aspect ratio applied. */
  width: number | null;
  height: number | null;
}

/** The content is not a media file, so trying again cannot help. */
export class UnreadableMediaError extends Error {
  constructor(cause: Error) {
    super('File is not readable as media', { cause });
    this.name = UnreadableMediaError.name;
  }
}

interface ProbeStream {
  codec_type: string;
  codec_name?: string;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  disposition?: { attached_pic?: number };
  side_data_list?: { rotation?: number }[];
}

interface ProbeOutput {
  streams: ProbeStream[];
  format: {
    format_name: string;
    duration?: string;
    tags?: { major_brand?: string };
  };
}

/** `ffprobe` reports both under this single name, as it does for WebM and MKV. */
const ISO_MEDIA_FORMAT = 'mov,mp4,m4a,3gp,3g2,mj2';
const MATROSKA_FORMAT = 'matroska,webm';
const EBML_DOC_TYPE_ID = Buffer.from([0x42, 0x82]);
const HEADER_BYTES = 4096;

/** The EBML `DocType` element: `webm` or `matroska`. */
function parseDocType(header: Buffer): string | null {
  const id = header.indexOf(EBML_DOC_TYPE_ID);
  if (id === -1) return null;
  const sizeAt = id + EBML_DOC_TYPE_ID.length;
  // The leading zeros of the first byte give the length of the size field
  const sizeLength = Math.clz32(header[sizeAt]) - 23;
  if (sizeLength > 4) return null;
  const size = header.readUIntBE(sizeAt, sizeLength) - 2 ** (7 * sizeLength);
  const start = sizeAt + sizeLength;
  return header.toString('ascii', start, start + size).replace(/\0+$/, '');
}

function displaySize(stream: ProbeStream | undefined) {
  if (!stream?.width || !stream.height) return { width: null, height: null };
  const [num, den] = (stream.sample_aspect_ratio ?? '').split(':').map(Number);
  const width =
    num > 0 && den > 0 ? Math.round((stream.width * num) / den) : stream.width;
  const rotation = stream.side_data_list?.find((d) => d.rotation)?.rotation;
  const sideways = Math.abs(rotation ?? 0) % 180 === 90;
  return sideways
    ? { width: stream.height, height: width }
    : { width, height: stream.height };
}

@Injectable()
export class MediaProbeService {
  /** Reads the metadata over HTTP, without downloading the whole file. */
  async probe(url: string, signal?: AbortSignal): Promise<MediaInfo> {
    const { streams, format } = await this.runProbe(url, signal);
    // Cover art is also reported as a video stream
    const video = streams.find(
      (s) => s.codec_type === 'video' && !s.disposition?.attached_pic,
    );
    const audio = streams.find((s) => s.codec_type === 'audio');
    const duration = Number(format.duration);

    return {
      durationSeconds: duration > 0 ? duration : null,
      ...displaySize(video),
      videoCodec: video?.codec_name ?? null,
      audioCodec: audio?.codec_name ?? null,
      container: await this.resolveContainer(url, format, signal),
    };
  }

  private async runProbe(
    url: string,
    signal?: AbortSignal,
  ): Promise<ProbeOutput> {
    try {
      const output = await runMediaTool(
        'ffprobe',
        ['-print_format', 'json', '-show_format', '-show_streams', url],
        signal,
      );
      return JSON.parse(output.toString()) as ProbeOutput;
    } catch (error) {
      const unreadable =
        error instanceof MediaToolError &&
        error.stderr.includes('Invalid data found when processing input');
      throw unreadable ? new UnreadableMediaError(error) : error;
    }
  }

  private async resolveContainer(
    url: string,
    { format_name, tags }: ProbeOutput['format'],
    signal?: AbortSignal,
  ): Promise<string> {
    if (format_name === ISO_MEDIA_FORMAT) {
      return tags?.major_brand?.trim() === 'qt' ? 'mov' : 'mp4';
    }
    if (format_name !== MATROSKA_FORMAT) return format_name;

    const response = await fetch(url, {
      headers: { Range: `bytes=0-${HEADER_BYTES - 1}` },
      signal,
    });
    // Anything but a partial answer could mean reading gigabytes
    if (response.status !== 206) {
      await response.body?.cancel();
      throw new Error(`Range request answered with ${response.status}`);
    }
    const docType = parseDocType(Buffer.from(await response.arrayBuffer()));
    return docType === 'webm' ? 'webm' : 'matroska';
  }
}
