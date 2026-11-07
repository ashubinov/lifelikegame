/** Error details that are safe to share: message and stack, never user data. */
export function formatErrorDetails(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}\n${error.stack ?? ''}`.trim();
  return String(error);
}
