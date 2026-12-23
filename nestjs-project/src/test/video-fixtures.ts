import { randomUUID } from 'node:crypto';
import { DataSource, DeepPartial } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { User } from '../users/entities/user.entity';
import { Video, VideoProcessingStatus } from '../videos/entities/video.entity';

/** A user with their channel, which is what owns videos. */
export async function createOwner(
  dataSource: DataSource,
  nickname = 'owner',
): Promise<{ userId: string; channelId: string }> {
  const user = await dataSource
    .getRepository(User)
    .save({ email: `${nickname}@example.com`, password: 'hashed' });
  const channel = await dataSource
    .getRepository(Channel)
    .save({ name: nickname, nickname, user_id: user.id });
  return { userId: user.id, channelId: channel.id };
}

/** The columns without a default, ready to insert. */
export function videoFields(
  channelId: string,
  overrides: DeepPartial<Video> = {},
) {
  const id = randomUUID();
  return {
    id,
    public_id: id.slice(0, 11),
    channel_id: channelId,
    original_filename: 'movie.mp4',
    content_type: 'video/mp4',
    size_bytes: 1024,
    storage_key: `videos/${id}/original`,
    part_size_bytes: 67108864,
    upload_expires_at: new Date(Date.now() + 86_400_000),
    ...overrides,
  };
}

/** An in-memory video with an upload open, for tests without a database. */
export function makeUploadingVideo(overrides: Partial<Video> = {}): Video {
  return Object.assign(new Video(), {
    id: 'video-id',
    public_id: 'abcdefghijk',
    processing_status: VideoProcessingStatus.UPLOADING,
    size_bytes: 100,
    part_size_bytes: 40,
    storage_key: 'videos/video-id/original',
    upload_id: 'upload-id',
    upload_expires_at: new Date(Date.now() + 60_000),
    ...overrides,
  });
}
