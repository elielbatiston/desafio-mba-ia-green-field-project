import { Controller, Get, Param, applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrorResponse } from '../common/openapi/api-error-response.decorator';
import type { SignedUrl } from '../storage/storage.service';
import { TemporaryUrlResponseDto } from './dto/temporary-url-response.dto';
import { VideoDetailsResponseDto } from './dto/video-details-response.dto';
import {
  ApiVideosController,
  VIDEO_NOT_FOUND_DESCRIPTION,
} from './videos-api.decorators';
import { ThrottleByUser, VIDEO_RATE_LIMITS } from './videos-throttle';
import { VideosService } from './videos.service';

const toTemporaryUrl = ({
  url,
  expiresAt,
}: SignedUrl): TemporaryUrlResponseDto => ({ url, expires_at: expiresAt });

/** Responses of the routes that hand out a URL of the video file. */
const ApiTemporaryUrlResponses = (description: string) =>
  applyDecorators(
    ApiResponse({ status: 200, description, type: TemporaryUrlResponseDto }),
    ApiErrorResponse(404, VIDEO_NOT_FOUND_DESCRIPTION),
    ApiErrorResponse(409, 'Video has not finished processing'),
  );

@ApiVideosController()
@Controller('videos')
export class VideosController {
  constructor(private readonly videos: VideosService) {}

  @Get(':publicId')
  @ThrottleByUser(VIDEO_RATE_LIMITS.GET_DETAILS)
  @ApiOperation({
    summary: 'Get a video',
    description: 'Returns the processing state and the extracted metadata.',
  })
  @ApiResponse({
    status: 200,
    description: 'Video details',
    type: VideoDetailsResponseDto,
  })
  @ApiErrorResponse(404, VIDEO_NOT_FOUND_DESCRIPTION)
  async getDetails(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoDetailsResponseDto> {
    const { video, thumbnailUrl } = await this.videos.getDetails(
      publicId,
      user.sub,
    );
    return {
      public_id: video.public_id,
      processing_status: video.processing_status,
      publication_status: video.publication_status,
      failure_reason: video.failure_reason,
      original_filename: video.original_filename,
      content_type: video.content_type,
      size_bytes: video.size_bytes,
      duration_seconds: video.duration_seconds,
      width: video.width,
      height: video.height,
      video_codec: video.video_codec,
      audio_codec: video.audio_codec,
      container: video.container,
      thumbnail_url: thumbnailUrl,
      created_at: video.created_at,
    };
  }

  @Get(':publicId/playback')
  @ThrottleByUser(VIDEO_RATE_LIMITS.PLAYBACK)
  @ApiOperation({
    summary: 'Get a playback URL',
    description:
      'Returns a temporary URL to stream the file, with support for ranges.',
  })
  @ApiTemporaryUrlResponses('Playback URL')
  async getPlaybackUrl(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<TemporaryUrlResponseDto> {
    return toTemporaryUrl(await this.videos.getPlaybackUrl(publicId, user.sub));
  }

  @Get(':publicId/download')
  @ThrottleByUser(VIDEO_RATE_LIMITS.DOWNLOAD)
  @ApiOperation({
    summary: 'Get a download URL',
    description:
      'Returns a temporary URL that downloads the file under its original name.',
  })
  @ApiTemporaryUrlResponses('Download URL')
  async getDownloadUrl(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<TemporaryUrlResponseDto> {
    return toTemporaryUrl(await this.videos.getDownloadUrl(publicId, user.sub));
  }
}
