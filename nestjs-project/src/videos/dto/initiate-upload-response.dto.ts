import { ApiProperty } from '@nestjs/swagger';
import {
  VideoProcessingStatus,
  VideoPublicationStatus,
} from '../entities/video.entity';

export class InitiateUploadResponseDto {
  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  public_id: string;

  @ApiProperty({ enum: VideoProcessingStatus, example: 'uploading' })
  processing_status: VideoProcessingStatus;

  @ApiProperty({ enum: VideoPublicationStatus, example: 'draft' })
  publication_status: VideoPublicationStatus;

  @ApiProperty({
    type: 'integer',
    example: 67108864,
    description: 'Size of each part; the last one may be smaller.',
  })
  part_size_bytes: number;

  @ApiProperty({ type: 'integer', example: 16 })
  part_count: number;

  @ApiProperty({ type: String, format: 'date-time' })
  upload_expires_at: Date;
}
