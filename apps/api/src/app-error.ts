export class AppError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const isAssetNameConflictError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("asset_name_conflict")
    || (message.includes("UNIQUE constraint failed: resource_folders") && message.includes("name_key"))
    || (message.includes("UNIQUE constraint failed: resources") && message.includes("name_key"));
};
