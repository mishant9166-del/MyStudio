import fs from 'fs';
import path from 'path';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface LogWriteResult {
  ok: boolean;
  error?: string;
}

export interface LoggerOptions {
  fileName?: string;
  maxBytes?: number;
  now?: () => Date;
  mirrorToConsole?: boolean;
}

export interface FileLogger {
  logFilePath: string;
  log: (level: LogLevel, source: string, message: string, detail?: unknown) => LogWriteResult;
  info: (source: string, message: string, detail?: unknown) => LogWriteResult;
  warn: (source: string, message: string, detail?: unknown) => LogWriteResult;
  error: (source: string, message: string, detail?: unknown) => LogWriteResult;
}

export function serializeLogDetail(detail: unknown): string {
  if (detail === undefined || detail === null) return '';
  if (detail instanceof Error) {
    return JSON.stringify({
      name: detail.name,
      message: detail.message,
      stack: detail.stack,
    });
  }
  if (typeof detail === 'string') {
    return detail;
  }
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

export function formatLogLine(
  timestampIso: string,
  level: LogLevel,
  source: string,
  message: string,
  detail?: unknown
): string {
  const safeSource = source.replace(/[\r\n]+/g, ' ').trim() || 'app';
  const safeMessage = message.replace(/[\r\n]+/g, ' ').trim();
  const detailText = serializeLogDetail(detail).replace(/[\r\n]+/g, ' | ');
  return detailText
    ? `[${timestampIso}] [${level}] [${safeSource}] ${safeMessage} -- ${detailText}\n`
    : `[${timestampIso}] [${level}] [${safeSource}] ${safeMessage}\n`;
}

export function createFileLogger(logDir: string, options: LoggerOptions = {}): FileLogger {
  const fileName = options.fileName ?? 'mystudio.log';
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const now = options.now ?? (() => new Date());
  const mirrorToConsole = options.mirrorToConsole ?? false;
  const logFilePath = path.join(logDir, fileName);
  const backupFilePath = `${logFilePath}.1`;

  const rotateIfNeeded = (incomingBytes: number): void => {
    if (!fs.existsSync(logFilePath)) return;
    const stats = fs.statSync(logFilePath);
    if (stats.size + incomingBytes > maxBytes) {
      if (fs.existsSync(backupFilePath)) {
        fs.unlinkSync(backupFilePath);
      }
      fs.renameSync(logFilePath, backupFilePath);
    }
  };

  const log = (level: LogLevel, source: string, message: string, detail?: unknown): LogWriteResult => {
    const line = formatLogLine(now().toISOString(), level, source, message, detail);

    if (mirrorToConsole) {
      if (level === 'ERROR') console.error(line.trimEnd());
      else if (level === 'WARN') console.warn(line.trimEnd());
      else console.log(line.trimEnd());
    }

    try {
      fs.mkdirSync(logDir, { recursive: true });
      rotateIfNeeded(Buffer.byteLength(line, 'utf8'));
      fs.appendFileSync(logFilePath, line, 'utf8');
      return { ok: true };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      if (mirrorToConsole) {
        console.error(`[logger] Failed to write to ${logFilePath}: ${errorMessage}`);
      }
      return { ok: false, error: errorMessage };
    }
  };

  return {
    logFilePath,
    log,
    info: (source, message, detail) => log('INFO', source, message, detail),
    warn: (source, message, detail) => log('WARN', source, message, detail),
    error: (source, message, detail) => log('ERROR', source, message, detail),
  };
}
