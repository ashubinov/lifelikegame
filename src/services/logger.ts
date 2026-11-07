/**
 * App logger (docs/01-architecture.md §9). In the desktop app it writes to the rotating
 * log file via `tauri-plugin-log`; in a plain browser it falls back to the console.
 *
 * RULE: never log API keys, prompts, note contents or review answers. Log event types,
 * ids and counts only.
 */
import { isTauri } from '@tauri-apps/api/core';
import { error as writeError, info as writeInfo, warn as writeWarn } from '@tauri-apps/plugin-log';

type Level = 'info' | 'warn' | 'error';

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value, (_key, v: unknown) =>
      v instanceof Error ? { name: v.name, message: v.message } : v,
    );
  } catch {
    return '[unserializable]';
  }
}

function write(level: Level, message: string, context?: unknown): void {
  const text = context === undefined ? message : `${message} ${stringify(context)}`;
  if (!isTauri()) {
    console[level](text);
    return;
  }
  const sink = { info: writeInfo, warn: writeWarn, error: writeError }[level];
  sink(text).catch(() => {
    // Logging must never throw into the app.
  });
}

export const logger = {
  info: (message: string, context?: unknown) => {
    write('info', message, context);
  },
  warn: (message: string, context?: unknown) => {
    write('warn', message, context);
  },
  error: (message: string, context?: unknown) => {
    write('error', message, context);
  },
};

/** Sends uncaught errors and unhandled promise rejections to the log. Returns an uninstall function. */
export function installGlobalErrorLogging(target: Window = window): () => void {
  const onError = (event: ErrorEvent): void => {
    logger.error('uncaught error', {
      message: event.message,
      source: event.filename,
      line: event.lineno,
    });
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    const reason: unknown = event.reason;
    logger.error(
      'unhandled rejection',
      reason instanceof Error ? reason : { reason: String(reason) },
    );
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
