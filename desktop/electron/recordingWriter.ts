import fs from 'fs';
import path from 'path';

export interface RecordingRecoveryMeta {
  id: string;
  targetPath: string;
  partialPath: string;
  startedAt: string;
  bytesWritten: number;
  settings?: Record<string, unknown>;
}

export interface WriteResult {
  ok: boolean;
  error?: string;
  bytesWritten?: number;
}

export interface StreamingRecordingWriter {
  id: string;
  targetPath: string;
  partialPath: string;
  metaPath: string;
  writeChunk: (chunk: Uint8Array) => Promise<WriteResult>;
  close: () => Promise<void>;
  getBytesWritten: () => number;
  cleanupMeta: () => void;
}

export function formatDiskError(err: unknown): string {
  const e = err as NodeJS.ErrnoException;
  if (e?.code === 'ENOSPC') {
    return 'Disk is full. Recording stopped to prevent data loss — free up disk space and retry.';
  }
  if (e?.code === 'EACCES' || e?.code === 'EPERM') {
    return `Permission denied while writing recording (${e.message}).`;
  }
  return err instanceof Error ? err.message : String(err);
}

export function createStreamingRecordingWriter(params: {
  id: string;
  targetPath: string;
  recoveryDir: string;
  settings?: Record<string, unknown>;
}): StreamingRecordingWriter {
  const partialPath = `${params.targetPath}.partial.webm`;
  const metaPath = path.join(params.recoveryDir, `${params.id}.recording.json`);

  fs.mkdirSync(path.dirname(params.targetPath), { recursive: true });
  fs.mkdirSync(params.recoveryDir, { recursive: true });

  const fd = fs.openSync(partialPath, 'w');
  let closed = false;
  let bytesWritten = 0;
  let writeChain: Promise<WriteResult> = Promise.resolve({ ok: true, bytesWritten: 0 });

  const persistMeta = () => {
    const meta: RecordingRecoveryMeta = {
      id: params.id,
      targetPath: params.targetPath,
      partialPath,
      startedAt: new Date().toISOString(),
      bytesWritten,
      settings: params.settings,
    };
    const tmp = `${metaPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8');
    fs.renameSync(tmp, metaPath);
  };

  persistMeta();

  const writeChunk = (chunk: Uint8Array): Promise<WriteResult> => {
    // Copy into a Buffer immediately so sequential async writes always preserve order
    const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    writeChain = writeChain.then((prev) => {
      if (!prev.ok) return prev;
      if (closed) return { ok: false, error: 'Recording writer is already closed.' };
      try {
        let offset = 0;
        while (offset < buf.length) {
          offset += fs.writeSync(fd, buf, offset, buf.length - offset);
        }
        bytesWritten += buf.length;
        // Periodically refresh byte count in sidecar meta for accurate recovery UI
        if (bytesWritten % (256 * 1024) < buf.length || bytesWritten === buf.length) {
          try { persistMeta(); } catch {}
        }
        return { ok: true, bytesWritten };
      } catch (err) {
        return { ok: false, error: formatDiskError(err), bytesWritten };
      }
    });
    return writeChain;
  };

  const close = async (): Promise<void> => {
    await writeChain;
    if (!closed) {
      closed = true;
      try { fs.fsyncSync(fd); } catch {}
      try { fs.closeSync(fd); } catch {}
    }
  };

  const cleanupMeta = (): void => {
    try {
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    } catch {}
  };

  return {
    id: params.id,
    targetPath: params.targetPath,
    partialPath,
    metaPath,
    writeChunk,
    close,
    getBytesWritten: () => bytesWritten,
    cleanupMeta,
  };
}

export function listRecoverableRecordings(recoveryDir: string): RecordingRecoveryMeta[] {
  if (!fs.existsSync(recoveryDir)) return [];
  const items: RecordingRecoveryMeta[] = [];
  for (const name of fs.readdirSync(recoveryDir)) {
    if (!name.endsWith('.recording.json')) continue;
    const metaPath = path.join(recoveryDir, name);
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as RecordingRecoveryMeta;
      if (meta.partialPath && fs.existsSync(meta.partialPath)) {
        const stat = fs.statSync(meta.partialPath);
        if (stat.size > 0) {
          items.push({ ...meta, bytesWritten: stat.size });
        }
      }
    } catch {}
  }
  return items;
}

export function discardRecoverableRecording(recoveryDir: string, id: string): void {
  const metaPath = path.join(recoveryDir, `${id}.recording.json`);
  if (!fs.existsSync(metaPath)) return;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as RecordingRecoveryMeta;
    if (meta.partialPath && fs.existsSync(meta.partialPath)) {
      fs.unlinkSync(meta.partialPath);
    }
  } catch {}
  try {
    fs.unlinkSync(metaPath);
  } catch {}
}
