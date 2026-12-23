import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StorageModule } from '../storage/storage.module';
import { Video } from '../videos/entities/video.entity';
import { MediaProbeService } from './media-probe.service';
import { ThumbnailService } from './thumbnail.service';
import { UploadCleanupConsumer } from './upload-cleanup.consumer';
import { UploadCleanupService } from './upload-cleanup.service';
import { VideoProcessingConsumer } from './video-processing.consumer';
import { VideoProcessingService } from './video-processing.service';

/** Worker only: importing it starts consuming the video queues. */
@Module({
  imports: [TypeOrmModule.forFeature([Video]), StorageModule],
  providers: [
    MediaProbeService,
    ThumbnailService,
    VideoProcessingService,
    VideoProcessingConsumer,
    UploadCleanupService,
    UploadCleanupConsumer,
  ],
})
export class VideoProcessingModule {}
