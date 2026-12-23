/** Containers and codecs that browsers can play (phase-03-videos/TD-06). */
const ACCEPTED_FORMATS: Readonly<
  Record<string, { video: readonly string[]; audio: readonly string[] }>
> = {
  mp4: { video: ['h264'], audio: ['aac'] },
  webm: { video: ['vp8', 'vp9', 'av1'], audio: ['opus', 'vorbis'] },
};

export interface MediaFormat {
  container: string;
  /** `null` when the file has no video track. */
  videoCodec: string | null;
  /** `null` when the file has no audio track, which is accepted. */
  audioCodec: string | null;
}

export function isAcceptedFormat({
  container,
  videoCodec,
  audioCodec,
}: MediaFormat): boolean {
  if (!Object.hasOwn(ACCEPTED_FORMATS, container) || videoCodec === null) {
    return false;
  }
  const { video, audio } = ACCEPTED_FORMATS[container];
  return (
    video.includes(videoCodec) &&
    (audioCodec === null || audio.includes(audioCodec))
  );
}
