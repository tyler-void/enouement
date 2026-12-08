// Path rules and the store's location — dependency-free, so the read hook's fast path can load them
// without pulling in the record parser, the store or the secret scanner (contracts/hooks.md §6).

export const STORE_DIR = ".knowledge";

export const GLOB_CHARS = /[*?[\]{}]/;

/**
 * Checks a repository-relative path as it must be written (data-model §2.1): `/` separators, no
 * leading `./`, no repeated `/`, no `.` or `..` segment, never absolute. Returns an error message,
 * or null when the path is acceptable. Refuses rather than repairs.
 */
export function checkRepoPath(p: unknown, opts: { glob?: boolean; dirSlash?: boolean } = {}): string | null {
  const { glob = true, dirSlash = true } = opts;
  if (typeof p !== "string") return "must be a string";
  if (p === "") return "must not be empty";
  if (p !== p.trim()) return "must not start or end with whitespace";
  if (/[\u0000-\u001f\u007f]/.test(p)) return "must not contain control characters";
  if (p.includes("\\")) return "must use / as the separator, not \\";
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return "must be relative to the repository root, not absolute";
  if (!glob && GLOB_CHARS.test(p)) return "must name one file, not a glob";
  const trailing = p.endsWith("/");
  if (trailing && !dirSlash) return "must name a file, not a directory";
  const segments = (trailing ? p.slice(0, -1) : p).split("/");
  for (const s of segments) {
    if (s === "") return "must not contain an empty segment (repeated or leading /)";
    if (s === ".") return "must not contain a `.` segment (write it without ./)";
    if (s === "..") return "must not contain a `..` segment";
  }
  return null;
}
