import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export const rehearsalMarker = "synthetic-workstation-rehearsal-v1\n";

/** Explicit synthetic namespace only; never grants financial posting. */
export function workstationRehearsalRoot(
  args: readonly string[],
  temporaryDirectory: string,
): string | null {
  const flag = "--workstation-rehearsal-root";
  const index = args.indexOf(flag);
  if (index < 0) return null;
  const root = args[index + 1];
  if (
    args.lastIndexOf(flag) !== index ||
    args.includes("--dev") ||
    args.includes("--sales-lab") ||
    !root ||
    !path.isAbsolute(root) ||
    path.dirname(root) !== path.resolve(temporaryDirectory) ||
    !/^pos-workstation-rehearsal-[a-zA-Z0-9]+$/.test(path.basename(root)) ||
    !lstatSync(root).isDirectory() ||
    lstatSync(root).isSymbolicLink() ||
    path.resolve(realpathSync(root)).toLowerCase() !==
      path.resolve(root).toLowerCase()
  )
    throw new Error("invalid_workstation_rehearsal");
  const marker = path.join(root, "synthetic-rehearsal-v1");
  if (
    !lstatSync(marker).isFile() ||
    lstatSync(marker).isSymbolicLink() ||
    lstatSync(marker).size !== Buffer.byteLength(rehearsalMarker) ||
    readFileSync(marker, "utf8") !== rehearsalMarker
  )
    throw new Error("invalid_workstation_rehearsal");
  return root;
}

export function recoveryWorkerArguments(
  packaged: boolean,
  workerPath: string,
  stage: string,
): string[] {
  return [
    packaged ? "--protected-recovery-worker" : workerPath,
    "--recovery-stage",
    stage,
  ];
}

export function restoredLaunchArguments(
  packaged: boolean,
  appPath: string,
  target: string,
  salesLab: boolean,
  rehearsalRoot: string | null = null,
): string[] {
  return [
    ...(packaged ? [] : [appPath]),
    "--recovery-profile",
    target,
    ...(!packaged && salesLab ? ["--sales-lab"] : []),
    ...(rehearsalRoot ? ["--workstation-rehearsal-root", rehearsalRoot] : []),
  ];
}
