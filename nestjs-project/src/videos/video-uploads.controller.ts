import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  applyDecorators,
} from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrorResponse } from '../common/openapi/api-error-response.decorator';
import { CompleteUploadResponseDto } from './dto/complete-upload-response.dto';
import { CompleteUploadDto } from './dto/complete-upload.dto';
import { InitiateUploadResponseDto } from './dto/initiate-upload-response.dto';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { SignUploadPartsResponseDto } from './dto/sign-upload-parts-response.dto';
import { SignUploadPartsDto } from './dto/sign-upload-parts.dto';
import { UploadProgressResponseDto } from './dto/upload-progress-response.dto';
import { VideoUploadsService } from './video-uploads.service';
import {
  ApiVideosController,
  VIDEO_NOT_FOUND_DESCRIPTION,
} from './videos-api.decorators';
import { ThrottleByUser, VIDEO_RATE_LIMITS } from './videos-throttle';

const INVALID_BODY = 'Validation failed';
const NOT_IN_PROGRESS = 'Video has no upload in progress';

/** Errors of the routes that need an upload still open. */
const ApiOpenUploadErrors = () =>
  applyDecorators(
    ApiErrorResponse(404, VIDEO_NOT_FOUND_DESCRIPTION),
    ApiErrorResponse(409, NOT_IN_PROGRESS),
    ApiErrorResponse(410, 'Upload window has expired'),
  );

@ApiVideosController()
@Controller('videos')
export class VideoUploadsController {
  constructor(private readonly uploads: VideoUploadsService) {}

  @Post()
  @ThrottleByUser(VIDEO_RATE_LIMITS.INITIATE_UPLOAD)
  @ApiOperation({
    summary: 'Start a video upload',
    description:
      'Creates the draft video and opens a multipart upload in the storage.',
  })
  @ApiResponse({
    status: 201,
    description: 'Upload started',
    type: InitiateUploadResponseDto,
  })
  @ApiErrorResponse(400, INVALID_BODY)
  async initiate(
    @CurrentUser() user: JwtPayload,
    @Body() dto: InitiateUploadDto,
  ): Promise<InitiateUploadResponseDto> {
    const { video, partCount } = await this.uploads.initiate(user.sub, {
      filename: dto.filename,
      contentType: dto.content_type,
      sizeBytes: dto.size_bytes,
    });
    return {
      public_id: video.public_id,
      processing_status: video.processing_status,
      publication_status: video.publication_status,
      part_size_bytes: video.part_size_bytes,
      part_count: partCount,
      upload_expires_at: video.upload_expires_at,
    };
  }

  @Post(':publicId/upload/parts')
  @HttpCode(HttpStatus.OK)
  @ThrottleByUser(VIDEO_RATE_LIMITS.SIGN_UPLOAD_PARTS)
  @ApiOperation({
    summary: 'Sign upload part URLs',
    description:
      'Returns temporary URLs to send each part directly to the storage with PUT.',
  })
  @ApiResponse({
    status: 200,
    description: 'Signed URLs',
    type: SignUploadPartsResponseDto,
  })
  @ApiErrorResponse(400, INVALID_BODY)
  @ApiOpenUploadErrors()
  @ApiErrorResponse(422, 'A part number is above the part count')
  async signParts(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: SignUploadPartsDto,
  ): Promise<SignUploadPartsResponseDto> {
    const { parts, expiresAt } = await this.uploads.signParts(
      user.sub,
      publicId,
      dto.part_numbers,
    );
    return {
      parts: parts.map((p) => ({ part_number: p.partNumber, url: p.url })),
      expires_at: expiresAt,
    };
  }

  @Get(':publicId/upload/parts')
  @ThrottleByUser(VIDEO_RATE_LIMITS.LIST_UPLOAD_PARTS)
  @ApiOperation({
    summary: 'List received upload parts',
    description:
      'Returns what the storage already holds, to resume an upload. When the file is already assembled, the list is empty and `file_assembled` is true.',
  })
  @ApiResponse({
    status: 200,
    description: 'Upload progress',
    type: UploadProgressResponseDto,
  })
  @ApiOpenUploadErrors()
  async listParts(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<UploadProgressResponseDto> {
    const progress = await this.uploads.listParts(user.sub, publicId);
    return {
      parts: progress.parts.map((p) => ({
        part_number: p.partNumber,
        etag: p.etag,
        size_bytes: p.size,
      })),
      part_size_bytes: progress.partSizeBytes,
      part_count: progress.partCount,
      upload_expires_at: progress.uploadExpiresAt,
      file_assembled: progress.fileAssembled,
    };
  }

  @Post(':publicId/upload/complete')
  @HttpCode(HttpStatus.ACCEPTED)
  @ThrottleByUser(VIDEO_RATE_LIMITS.COMPLETE_UPLOAD)
  @ApiOperation({
    summary: 'Complete a video upload',
    description: 'Assembles the file and queues the video for processing.',
  })
  @ApiResponse({
    status: 202,
    description: 'Upload completed, processing queued',
    type: CompleteUploadResponseDto,
  })
  @ApiErrorResponse(400, INVALID_BODY)
  @ApiOpenUploadErrors()
  @ApiErrorResponse(
    422,
    'Parts are missing, do not match what was sent or, except for the last one, do not have `part_size_bytes`',
  )
  async complete(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: CompleteUploadDto,
  ): Promise<CompleteUploadResponseDto> {
    const video = await this.uploads.complete(
      user.sub,
      publicId,
      dto.parts.map((p) => ({ partNumber: p.part_number, etag: p.etag })),
    );
    return {
      public_id: video.public_id,
      processing_status: video.processing_status,
    };
  }

  @Delete(':publicId/upload')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ThrottleByUser(VIDEO_RATE_LIMITS.CANCEL_UPLOAD)
  @ApiOperation({
    summary: 'Cancel a video upload',
    description: 'Removes the draft video and the parts already sent.',
  })
  @ApiResponse({ status: 204, description: 'Upload cancelled' })
  @ApiErrorResponse(404, VIDEO_NOT_FOUND_DESCRIPTION)
  @ApiErrorResponse(409, NOT_IN_PROGRESS)
  async cancel(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<void> {
    await this.uploads.cancel(user.sub, publicId);
  }
}
