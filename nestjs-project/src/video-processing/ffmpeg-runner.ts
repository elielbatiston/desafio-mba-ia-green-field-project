import { spawn } from 'node:child_process';

/** The input is a signed storage URL: no local files, pipes or other schemes. */
const INPUT_PROTOCOLS = 'http,https,tcp,tls';
const ERROR_DETAIL_CHARS = 2000;
/** Bound of the raw text kept while the process runs. */
const STDERR_BUFFER_CHARS = 64 * 1024;

export class MediaToolError extends Error {
  constructor(
    binary: string,
    exitCode: number | null,
    readonly stderr: string,
  ) {
    super(`${binary} exited with code ${exitCode}: ${stderr}`);
    this.name = MediaToolError.name;
  }
}

/** A cut line is dropped: without its start, a URL would escape the redaction. */
function keepWholeLines(text: string): string {
  if (text.length <= STDERR_BUFFER_CHARS) return text;
  const tail = text.slice(-STDERR_BUFFER_CHARS);
  const lineBreak = tail.indexOf('\n');
  return lineBreak === -1 ? '' : tail.slice(lineBreak + 1);
}

/** Signed URLs carry credentials, and ffmpeg prints its input in errors. */
function redactQueryStrings(text: string): string {
  return text.replace(/(https?:\/\/[^\s?'"]+)\?[^\s'"]*/g, '$1');
}

/**
 * Runs `ffmpeg` or `ffprobe` without a shell and resolves with its standard
 * output. Aborting `signal` kills the process.
 */
export function runMediaTool(
  binary: 'ffmpeg' | 'ffprobe',
  args: string[],
  signal?: AbortSignal,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      binary,
      ['-v', 'error', '-protocol_whitelist', INPUT_PROTOCOLS, ...args],
      { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL' },
    );
    const stdout: Buffer[] = [];
    let stderr = '';
    let failure: Error | undefined;

    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = keepWholeLines(stderr + chunk.toString());
    });
    // Also how an abort is reported; settle only once the process is gone
    child.on('error', (error) => (failure = error));
    child.on('close', (exitCode) => {
      if (failure) return reject(failure);
      if (exitCode !== 0) {
        // Redact first: cutting the text could split a URL
        const detail = redactQueryStrings(stderr.trim()).slice(
          -ERROR_DETAIL_CHARS,
        );
        return reject(new MediaToolError(binary, exitCode, detail));
      }
      resolve(Buffer.concat(stdout));
    });
  });
}
