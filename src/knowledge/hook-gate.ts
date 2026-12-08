// The read hook's fast path (contracts/hooks.md §6, tier 2).
//
// A `PostToolUse(Read)` hook fires on every file the agent reads, and almost every time it has
// nothing to say: the file is in no module, or this session has already been shown both the module's
// view and the file's records. Loading the full hook to find that out — the store, the record
// parser, the secret scanner, node:fs — cost +6.4 ms over an empty Bun program; the budget is +5 ms.
// This gate answers only "certainly a miss", using nothing but Bun's own file APIs and the same
// pure rules the full hook uses: modules-core for module resolution, and the marker names below,
// which hooks.ts imports from here so the two cannot drift.
//
// It is safe by construction: whenever it is not certain — no CLAUDE_PROJECT_DIR, a path not
// spelled under it, an unreadable payload, an invalid modules.yaml, no session id — it returns
// false and the full hook runs exactly as before. The one case it cannot see is a symbolic link
// INSIDE the repository: the full hook resolves links before choosing a module, the gate does not,
// so a read through such a link can be treated as a miss. That costs a view not being shown on that
// read — never a wrong answer — and `enou brief` / `enou view` remain the explicit path.

import { parseModules, resolveModule } from "./modules-core";
import { STORE_DIR } from "./paths";
import { fileExists, readTextFile } from "./platform";

/**
 * FNV-1a, 64-bit, as hex. Marker names need to be stable and spread out, not secret — and loading
 * node:crypto costs ~6 ms, more than the whole tier-2 budget of a hook that fires on every read.
 */
export function fnv1a64(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

export function sessionKey(id: unknown): string | null {
  if (typeof id !== "string" || id === "") return null;
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : `h${fnv1a64(id)}`;
}

/** A readable, filesystem-safe marker name for a path; long paths fall back to a hash. */
export function hashName(s: string): string {
  const enc = encodeURIComponent(s).replace(/\./g, "%2E");
  return enc.length <= 180 ? enc : `h${fnv1a64(s)}`;
}

/** A plain absolute path: no `.`/`..` segments, no repeated `/`. Anything else is left to the full hook. */
function plainAbsolute(p: string): boolean {
  return p.startsWith("/") && !/\/\/|\/\.\.?(\/|$)/.test(p);
}

/** True only when the full post-read hook would certainly print nothing. */
export async function postReadIsMiss(stdin: string, env: Record<string, string | undefined>): Promise<boolean> {
  let payload: { session_id?: unknown; tool_input?: { file_path?: unknown } };
  try {
    payload = JSON.parse(stdin);
  } catch {
    return false;
  }
  const root = env.CLAUDE_PROJECT_DIR?.replace(/\/+$/, "");
  const file = payload?.tool_input?.file_path;
  if (!root || !plainAbsolute(root) || typeof file !== "string" || !plainAbsolute(file)) return false;
  if (!file.startsWith(`${root}/`)) return false;
  const rel = file.slice(root.length + 1);
  if (rel.startsWith(`${STORE_DIR}/`)) return true; // the full hook never delivers on reads of the store

  const text = await readTextFile(`${root}/${STORE_DIR}/modules.yaml`);
  if (text === null) return false; // let the full hook decide where the store is
  const modules = parseModules(text);
  if (!modules.ok) return false; // the full hook reports the invalid file
  const res = resolveModule(modules.config, rel);
  if (!res) return true;

  const key = sessionKey(payload.session_id);
  const base = (env.XDG_RUNTIME_DIR || env.TMPDIR || "/tmp").replace(/\/+$/, "");
  if (!key || !plainAbsolute(base)) return false;
  let dir = `${base}/enou`;
  if (dir === root || dir.startsWith(`${root}/`)) dir = "/tmp/enou"; // same rule as markerRoot
  const view = `${dir}/${key}/view/`;
  return (await fileExists(`${view}m-${hashName(res.module.path)}`)) && (await fileExists(`${view}f-${hashName(rel)}`));
}
