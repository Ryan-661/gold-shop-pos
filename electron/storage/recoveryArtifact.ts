import { lstat, realpath, mkdtemp, link, rm, open } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";

const SIDECARS = ["", "-wal", "-shm", "-journal"] as const;

function pathKey(path: string): string {
  return process.platform === "win32" ? path.toLowerCase() : path;
}

export async function requireAbsent(path: string): Promise<void> {
  try {
    await lstat(path); // Includes dangling symlinks; never follow a destination.
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return;
    throw error;
  }
  throw new Error(`Recovery destination already exists: ${path}`);
}

/** Trusted, quiescent directories only; not a hostile-filesystem security boundary. */
export async function publishRecoveryArtifact<T>(
  destination: string,
  protectedPaths: readonly string[],
  create: (temporary: string) => Promise<T>,
): Promise<T & { readonly path: string }> {
  const name = basename(destination);
  if (
    !isAbsolute(destination) ||
    destination.includes("\0") ||
    /[<>:"|?*\\/]/.test(name) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name)
  ) {
    throw new Error(
      "Recovery destination must be an absolute ordinary file path",
    );
  }
  const parent = await realpath(dirname(destination)); // Resolve junction/parent aliases.
  const target = join(parent, name);
  const protectedKeys = new Set(
    protectedPaths.flatMap((path) =>
      SIDECARS.map((suffix) => pathKey(path + suffix)),
    ),
  );
  const check = async (): Promise<void> => {
    for (const suffix of SIDECARS) {
      if (protectedKeys.has(pathKey(target + suffix))) {
        throw new Error(
          "Recovery paths must not alias the source or its sidecars",
        );
      }
      await requireAbsent(target + suffix);
    }
  };
  await check();
  const directory = await mkdtemp(join(parent, ".pos-recovery-"));
  try {
    const temporary = join(directory, "database.sqlite");
    const result = await create(temporary);
    const handle = await open(temporary, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    await check();
    // Same-volume hard-link publication is exclusive (EEXIST), unlike rename.
    // Native sqlite.backup() can overwrite, so it only ever sees our private path.
    await link(temporary, target);
    return { ...result, path: target };
  } finally {
    // Only this operation's randomly created directory is removed, never target.
    await rm(directory, { recursive: true });
  }
}
