import { isAcceptedFormat } from './accepted-formats';

describe('isAcceptedFormat', () => {
  it.each([
    ['mp4', 'h264', 'aac'],
    ['mp4', 'h264', null],
    ['webm', 'vp8', 'vorbis'],
    ['webm', 'vp9', 'opus'],
    ['webm', 'av1', null],
  ])('should accept %s with %s and %s', (container, videoCodec, audioCodec) => {
    expect(isAcceptedFormat({ container, videoCodec, audioCodec })).toBe(true);
  });

  it.each([
    ['mov', 'h264', 'aac'],
    ['matroska', 'vp9', 'opus'],
    ['mp4', 'hevc', 'aac'],
    ['mp4', 'vp9', 'aac'],
    ['mp4', 'h264', 'mp3'],
    ['webm', 'h264', 'opus'],
    ['webm', 'vp9', 'aac'],
    ['mp4', null, 'aac'],
    ['avi', 'h264', 'aac'],
    ['constructor', 'h264', 'aac'],
  ])('should reject %s with %s and %s', (container, videoCodec, audioCodec) => {
    expect(isAcceptedFormat({ container, videoCodec, audioCodec })).toBe(false);
  });
});
