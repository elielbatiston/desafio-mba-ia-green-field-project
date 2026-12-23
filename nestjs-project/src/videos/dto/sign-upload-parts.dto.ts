import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Min,
} from 'class-validator';
import { MAX_SIGNED_PARTS_PER_REQUEST } from '../video-upload.constants';

export class SignUploadPartsDto {
  /** Numbers of the parts to sign, starting at 1, without repetition. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SIGNED_PARTS_PER_REQUEST)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  part_numbers: number[];
}
