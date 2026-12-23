import { ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { ApiErrorEnvelope } from './api-error-envelope.dto';

/** Documents an error status with the envelope every endpoint returns. */
export function ApiErrorResponse(status: number, description: string) {
  return ApiResponse({
    status,
    description,
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  });
}
