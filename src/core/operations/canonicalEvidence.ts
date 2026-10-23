/** Internal captured/generated JSON evidence only; not a runtime input validator. */
export function canonicalEvidence(value: unknown): string {
  function canonical(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
      );
    return v;
  }
  const text = JSON.stringify(canonical(value));
  if (typeof text !== "string") throw new Error("invalid_canonical_evidence");
  return text;
}
