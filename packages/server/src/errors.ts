export type AppErrorStatus = 400 | 404 | 422 | 502 | 503 | 500;

export class AppError extends Error {
  readonly status: AppErrorStatus;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    status: AppErrorStatus,
    message: string,
    options?: { code?: string; details?: unknown },
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = options?.code;
    this.details = options?.details;
  }
}
