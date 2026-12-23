import { randomUUID } from 'node:crypto';
import { DataSource, DeepPartial, Repository } from 'typeorm';
import { Channel } from '../../channels/entities/channel.entity';
import {
  cleanAllTables,
  createTestDataSource,
  ALL_ENTITIES,
} from '../../test/create-test-data-source';
import { User } from '../../users/entities/user.entity';
import {
  Video,
  VideoProcessingStatus,
  VideoPublicationStatus,
} from './video.entity';

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let channelId: string;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    videoRepository = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);

    const user = await dataSource
      .getRepository(User)
      .save({ email: 'owner@example.com', password: 'hashed' });
    const channel = await dataSource
      .getRepository(Channel)
      .save({ name: 'Owner', nickname: 'owner', user_id: user.id });
    channelId = channel.id;
  });

  function requiredFields(overrides: DeepPartial<Video> = {}) {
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

  it('should default to uploading and draft with only the required fields', async () => {
    const fields = requiredFields();
    await videoRepository.insert(fields);

    const found = await videoRepository.findOneByOrFail({ id: fields.id });

    expect(found.processing_status).toBe(VideoProcessingStatus.UPLOADING);
    expect(found.publication_status).toBe(VideoPublicationStatus.DRAFT);
    expect(found.failure_reason).toBeNull();
    expect(found.created_at).toBeInstanceOf(Date);
    expect(found.updated_at).toBeInstanceOf(Date);
  });

  it('should enforce unique public_id', async () => {
    await videoRepository.insert(requiredFields({ public_id: 'duplicated1' }));

    await expect(
      videoRepository.insert(requiredFields({ public_id: 'duplicated1' })),
    ).rejects.toThrow(/unique constraint/);
  });

  it('should enforce unique storage_key', async () => {
    await videoRepository.insert(requiredFields({ storage_key: 'same' }));

    await expect(
      videoRepository.insert(requiredFields({ storage_key: 'same' })),
    ).rejects.toThrow(/unique constraint/);
  });

  it('should reject a video pointing to a missing channel', async () => {
    await expect(
      videoRepository.insert(requiredFields({ channel_id: randomUUID() })),
    ).rejects.toThrow(/foreign key constraint/);
  });

  it('should read size_bytes above 32 bits back as the same number', async () => {
    const fields = requiredFields({ size_bytes: 10737418240 });
    await videoRepository.insert(fields);

    const found = await videoRepository.findOneByOrFail({ id: fields.id });

    expect(found.size_bytes).toBe(10737418240);
  });

  it('should not return upload_id in a default query', async () => {
    const fields = requiredFields({ upload_id: 'multipart-upload-id' });
    await videoRepository.insert(fields);

    const found = await videoRepository.findOneByOrFail({ id: fields.id });
    const selected = await videoRepository.findOneOrFail({
      where: { id: fields.id },
      select: { id: true, upload_id: true },
    });

    expect(found.upload_id).toBeUndefined();
    expect(selected.upload_id).toBe('multipart-upload-id');
  });
});
