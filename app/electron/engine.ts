// The asset engine: one native process, started on demand, spoken to one JSON
// request per line. Parsing never runs in the renderer or on the UI thread, and
// a crash of the engine costs one request instead of the window.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export interface EngineAnswer<T> {
  ok: boolean;
  result?: T;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 120_000;

export class AssetEngine {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private buffer = "";
  private nextId = 1;
  private starting: Promise<void> | null = null;
  private lastError: string | null = null;

  constructor(private readonly binary: string) {}

  get path(): string {
    return this.binary;
  }

  get error(): string | null {
    return this.lastError;
  }

  async start(): Promise<void> {
    if (this.child && !this.child.killed) return;
    if (this.starting) return this.starting;
    this.starting = new Promise<void>((resolve, reject) => {
      if (!existsSync(this.binary)) {
        this.lastError = `The asset engine was not found at ${this.binary}.`;
        reject(new Error(this.lastError));
        return;
      }
      const child = spawn(this.binary, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => this.onData(chunk));
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        // Diagnostics only; the protocol answers on stdout.
        console.error("[engine]", chunk.trim());
      });
      child.on("error", (error) => {
        this.lastError = `The asset engine could not start: ${error.message}`;
        this.failAll(new Error(this.lastError));
        reject(error);
      });
      child.on("exit", (code) => {
        this.child = null;
        this.starting = null;
        if (this.pending.size > 0) {
          this.lastError = `The asset engine stopped (exit code ${code ?? "unknown"}).`;
          this.failAll(new Error(this.lastError));
        }
      });
      this.child = child;
      this.lastError = null;
      resolve();
    }).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let at: number;
    while ((at = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      if (!line) continue;
      let answer: { id?: number; ok?: boolean; result?: unknown; error?: string };
      try {
        answer = JSON.parse(line);
      } catch {
        continue;
      }
      const id = answer.id ?? -1;
      const waiting = this.pending.get(id);
      if (!waiting) continue;
      this.pending.delete(id);
      clearTimeout(waiting.timer);
      if (answer.ok) waiting.resolve(answer.result);
      else waiting.reject(new Error(answer.error ?? "the engine refused the request"));
    }
  }

  private failAll(error: Error): void {
    for (const [, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.reject(error);
    }
    this.pending.clear();
  }

  async request<T>(op: string, params: Record<string, unknown> = {}): Promise<T> {
    await this.start();
    const child = this.child;
    if (!child) throw new Error(this.lastError ?? "The asset engine is not running.");
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`The asset engine did not answer "${op}" within ${REQUEST_TIMEOUT_MS / 1000} s.`));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, op, ...params })}\n`, (error) => {
        if (!error) return;
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  dispose(): void {
    this.child?.kill();
    this.child = null;
    this.failAll(new Error("The asset engine was closed."));
  }
}

/**
 * Where the engine binary is: next to the app in a packaged build, or in the
 * Rust target folder while developing. `MIST_ENGINE_PATH` overrides both, which
 * is what the tests and a custom build use.
 */
export function engineBinaryPath(options: { resourcesPath?: string; isPackaged: boolean; appRoot: string }): string {
  const exe = process.platform === "win32" ? "mist-asset-engine.exe" : "mist-asset-engine";
  const fromEnv = process.env.MIST_ENGINE_PATH;
  if (fromEnv && fromEnv.trim()) return fromEnv;
  if (options.isPackaged && options.resourcesPath) return path.join(options.resourcesPath, "bin", exe);
  return path.join(options.appRoot, "..", "engine", "target", "release", exe);
}
