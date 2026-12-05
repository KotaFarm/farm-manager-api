/* The error envelope every answer uses (`ApiErrorBody` in api-error.ts), for OpenAPI. */

export class ApiErrorInfoDto {
  /** Stable code to branch on, e.g. NOT_FOUND, VALIDATION, RATE_LIMITED. Never renamed. */
  code!: string;
  /** One readable sentence. */
  message!: string;
  /** Validation problems, one sentence each. */
  details?: string[];
}

export class ApiErrorDto {
  statusCode!: number;
  error!: ApiErrorInfoDto;
  /** Quote it when reporting a problem. */
  requestId?: string;
}
