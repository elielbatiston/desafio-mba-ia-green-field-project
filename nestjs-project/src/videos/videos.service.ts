import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VideoNotFoundException } from '../common/exceptions/domain.exception';
import { Video } from './entities/video.entity';

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
  ) {}

  /**
   * A video owned by someone else is reported as not found, so that drafts
   * are not revealed.
   */
  async findOwned(
    publicId: string,
    userId: string,
    { withUploadId = false } = {},
  ): Promise<Video> {
    const query = this.videos
      .createQueryBuilder('video')
      .innerJoin('video.channel', 'channel')
      .where('video.public_id = :publicId', { publicId })
      .andWhere('channel.user_id = :userId', { userId });
    if (withUploadId) query.addSelect('video.upload_id');

    const video = await query.getOne();
    if (!video) throw new VideoNotFoundException();
    return video;
  }
}
