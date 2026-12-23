import { ApiProperty } from '@nestjs/swagger';
import {
  VideoFailureReason,
  VideoProcessingStatus,
  VideoPublicationStatus,
} from '../entities/video.entity';

export class VideoDetailsResponseDto {
  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  public_id: string;

  @ApiProperty({ enum: VideoProcessingStatus, example: 'ready' })
  processing_status: VideoProcessingStatus;

  @ApiProperty({ enum: VideoPublicationStatus, example: 'draft' })
  publication_status: VideoPublicationStatus;

  @ApiProperty({ enum: VideoFailureReason, nullable: true, example: null })
  failure_reason: VideoFailureReason | null;

  @ApiProperty({ example: 'movie.mp4' })
  original_filename: string;

  @ApiProperty({ example: 'video/mp4' })
  content_type: string;

  @ApiProperty({ type: 'integer', example: 1073741824 })
  size_bytes: number;

  @ApiProperty({ type: Number, nullable: true, example: 63.5 })
  duration_seconds: number | null;

  @ApiProperty({ type: 'integer', nullable: true, example: 1920 })
  width: number | null;

  @ApiProperty({ type: 'integer', nullable: true, example: 1080 })
  height: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'h264' })
  video_codec: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'aac' })
  audio_codec: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'mp4' })
  container: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Temporary URL of the thumbnail',
  })
  thumbnail_url: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at: Date;
}
