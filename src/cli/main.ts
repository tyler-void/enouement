#!/usr/bin/env bun
// `enou` — the command surface every other surface calls (contracts/cli.md, FR-022).
//
// Exit codes: 0 success · 1 refused (bad input, failed validation, secret detected) · 2 `lint`
// found something a reviewer must see · 3 the tool itself failed. 3 is separate from 1 so a broken
// tool never looks like a careful one; the stack trace is printed only with ENOU_DEBUG set.
//
// This file is deliberately thin. The read hook runs on every file an agent reads and almost always
// has nothing to say, so `enou hook post-read` first asks hook-gate.ts — Bun file APIs and pure
// rules only — whether this read is certainly a miss, and loads the full CLI (run.ts) only when it
// is not (contracts/hooks.md §6, tier 2).

import type { Io } from "./io";
import { postReadIsMiss } from "../knowledge/hook-gate";
import { readStdinText } from "../knowledge/platform";

export type { Io } from "./io";

export async function main(argv: readonly string[], io: Io): Promise<number> {
  return (await import("./run")).main(argv, io);
}

if (import.meta.main) {
  // A reader that goes away early (`enou why x | head`) is not an error: stop writing quietly instead
  // of crashing with an EPIPE stack trace. Any other write error still surfaces. The listener is
  // attached on the first write, not at start-up: touching process.stdout initialises the stream,
  // and a hook that has nothing to say must not pay for that (measured: +22 ms against the tier-2
  // guard when attached eagerly; contracts/hooks.md §6).
  let readerGone = false;
  let listening = false;
  const isEpipe = (e: unknown) => (e as { code?: string } | null)?.code === "EPIPE";
  const write = (stream: NodeJS.WriteStream, t: string) => {
    if (stream === process.stdout) {
      if (readerGone) return;
      if (!listening) {
        listening = true;
        stream.on("error", (e) => {
          if (isEpipe(e)) readerGone = true;
          else throw e;
        });
      }
    }
    try {
      stream.write(t.endsWith("\n") ? t : `${t}\n`);
    } catch (e) {
      if (isEpipe(e) && stream === process.stdout) readerGone = true;
      else throw e;
    }
  };
  const argv = process.argv.slice(2);
  // The read hook's fast path: read the payload once; if the gate is certain this read is a miss,
  // stop here with nothing printed. Otherwise the full hook runs, given the payload already read.
  let stdin: string | undefined;
  let miss = false;
  if (argv.length === 2 && argv[0] === "hook" && argv[1] === "post-read") {
    stdin = await readStdinText();
    miss = await postReadIsMiss(stdin, process.env);
  }
  const code = miss
    ? 0
    : await main(argv, {
        cwd: process.cwd(),
        env: process.env,
        out: (t) => write(process.stdout, t),
        err: (t) => write(process.stderr, t),
        ...(stdin !== undefined ? { stdin: () => stdin } : {}),
      });
  // Never exit explicitly: an explicit exit ends the process before a large write to a pipe has drained, and the
  // reader gets a truncated answer (measured: 131,072 of 2,177,108 bytes; research.md §11.2). With
  // the exit code set, the process ends on its own once stdout and stderr are flushed.
  process.exitCode = code;
}
