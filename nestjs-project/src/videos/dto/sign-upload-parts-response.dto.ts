import { ApiProperty } from '@nestjs/swagger';

export class SignedUploadPartDto {
  @ApiProperty({ type: 'integer', example: 1 })
  part_number: number;

  @ApiProperty({ format: 'uri' })
  url: string;
}

export class SignUploadPartsResponseDto {
  @ApiProperty({ type: () => [SignedUploadPartDto] })
  parts: SignedUploadPartDto[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When the URLs expire.',
  })
  expires_at: Date;
}
