import { ApiProperty } from '@nestjs/swagger';

export class TemporaryUrlResponseDto {
  @ApiProperty({ description: 'Signed URL of the video file in the storage' })
  url: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expires_at: Date;
}
