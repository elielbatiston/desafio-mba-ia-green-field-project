import { ApiProperty } from '@nestjs/swagger';

export class ReceivedUploadPartDto {
  @ApiProperty({ type: 'integer', example: 1 })
  part_number: number;

  @ApiProperty({ example: '"9b2cf535f27731c974343645a3985328"' })
  etag: string;

  @ApiProperty({ type: 'integer', example: 67108864 })
  size_bytes: number;
}

export class UploadProgressResponseDto {
  @ApiProperty({ type: () => [ReceivedUploadPartDto] })
  parts: ReceivedUploadPartDto[];

  @ApiProperty({ type: 'integer', example: 67108864 })
  part_size_bytes: number;

  @ApiProperty({ type: 'integer', example: 16 })
  part_count: number;

  @ApiProperty({ type: String, format: 'date-time' })
  upload_expires_at: Date;

  @ApiProperty({
    description:
      'The file is already assembled in the storage: there is no part left to send, only the completion to repeat.',
    example: false,
  })
  file_assembled: boolean;
}
