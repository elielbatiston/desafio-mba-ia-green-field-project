import {
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ACCEPTED_CONTENT_TYPES,
  MAX_FILENAME_LENGTH,
  MAX_UPLOAD_SIZE_BYTES,
} from '../video-upload.constants';

export class InitiateUploadDto {
  /** Original file name. */
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_FILENAME_LENGTH)
  filename: string;

  @IsIn(ACCEPTED_CONTENT_TYPES)
  content_type: string;

  /** File size in bytes, up to 10GB. */
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD_SIZE_BYTES)
  size_bytes: number;
}
