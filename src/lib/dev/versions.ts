/** Numéros de version : comparaison et version suivante (2 → 2.1, 2.6 → 2.7, 1.1.9 → 1.1.10). */
export const VERSION_RE = /^\d+(\.\d+){0,2}$/;
export function cmpVersion(a: string, b: string) {
  const pa = a.split(".").map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}
export function bumpVersion(v: string) {
  const p = v.split(".");
  if (p.length === 1) return `${p[0]}.1`;
  p[p.length - 1] = String((Number.parseInt(p.at(-1)!, 10) || 0) + 1);
  return p.join(".");
}
/** La version à proposer : juste après la plus haute connue (App Store, builds TestFlight, versions du QG). */
export function nextVersion(known: (string | null | undefined)[]) {
  const list = known.filter((v): v is string => Boolean(v && VERSION_RE.test(v))).sort(cmpVersion);
  return list.length ? bumpVersion(list.at(-1)!) : "1.0";
}
