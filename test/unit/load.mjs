// Loads the extension's pure scripts the way Chrome does: plain scripts that share one global scope.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const ext = new URL("../../extension/", import.meta.url);
for (const f of ["config.js", "validate.js", "store.js", "search.js", "runs.js", "hash.js", "preview.js"]) {
  vm.runInThisContext(readFileSync(new URL(f, ext), "utf8"), { filename: f });
}
const take = name => vm.runInThisContext(name);
export const DXConfig = take("DXConfig");
export const V = take("DXValidate");
export const DXStore = take("DXStore");
export const SlideSearch = take("SlideSearch");
export const SlideRuns = take("SlideRuns");
export const DXHash = take("DXHash");
export const DXPreview = take("DXPreview");
