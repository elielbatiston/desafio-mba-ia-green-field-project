import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../common/openapi/api-error-response.decorator';

export const VIDEO_NOT_FOUND_DESCRIPTION =
  'Video does not exist or belongs to another user';

/** What every video route documents, whichever controller serves it. */
export const ApiVideosController = () =>
  applyDecorators(
    ApiTags('videos'),
    ApiBearerAuth('access-token'),
    ApiErrorResponse(401, 'Missing or invalid access token'),
    ApiErrorResponse(429, 'Too many requests'),
  );
