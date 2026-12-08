// Module declarations: the pure rules live in modules-core.ts; this adds reading the file.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MODULES_FILE, parseModules, PUBLISHED_DEFAULTS, type ModulesResult } from "./modules-core";

export * from "./modules-core";

/** No file means nothing is declared — every path is uncovered, which is a valid state. */
export function loadModules(root: string): ModulesResult {
  const file = join(root, MODULES_FILE);
  if (!existsSync(file)) return { ok: true, config: { defaults: { ...PUBLISHED_DEFAULTS }, modules: [] } };
  return parseModules(readFileSync(file, "utf8"));
}
