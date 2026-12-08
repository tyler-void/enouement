// The I/O a command runs against — injected, so tests drive the CLI in-process.

export interface Io {
  cwd: string;
  env: Record<string, string | undefined>;
  out: (text: string) => void;
  err: (text: string) => void;
  /** Reads all of stdin (for `--body-file -` and hook payloads). Injected by tests. */
  stdin?: () => string;
}
