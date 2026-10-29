import path from "node:path";
import process from "node:process";
import console from "node:console";
import { verifyCandidate } from "./workstation-files.mjs";
const candidate = process.argv[2];
if (!candidate || !path.isAbsolute(candidate))
  throw new Error("absolute_candidate_required");
const manifest = await verifyCandidate(candidate, process.argv[3]);
console.log(
  `Verified ${manifest.files.length} unchanged candidate files. Profile posting requires its separate owner authorization. No acceptance or rebuild performed.`,
);
