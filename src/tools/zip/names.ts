const encoder = new TextEncoder();

/** Truncate on Unicode code point boundaries and reserve room for a collision suffix. */
function truncateUtf8(value: string, budget: number): string {
  let output = "";
  let bytes = 0;
  for (const char of value) {
    const length = encoder.encode(char).length;
    if (bytes + length > budget) break;
    output += char;
    bytes += length;
  }
  return output;
}

/** ZIP entries are flat, portable and unique even on case-insensitive file systems. */
export function uniqueZipNames(names: readonly string[]): readonly string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let safe = Array.from(name.normalize("NFC"), (char) =>
      /[<>:"/\\|?*]/.test(char) || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? "_" : char,
    ).join("").trim().replace(/[. ]+$/, "");
    if (!safe || safe === "." || safe === "..") safe = "file";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe)) safe = "_" + safe;
    const dot = safe.lastIndexOf(".");
    // Reserve space for numeric collision suffixes; keep extensions reasonable.
    const hasExtension = dot > 0 && safe.length - dot <= 20;
    const suffix = hasExtension ? safe.slice(dot) : "";
    const stem = truncateUtf8(hasExtension ? safe.slice(0, dot) : safe, 230 - encoder.encode(suffix).length) || "file";
    let candidate = stem + suffix;
    let collision = 2;
    while (used.has(candidate.toLowerCase())) candidate = `${stem} (${collision++})${suffix}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
