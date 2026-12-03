import "server-only";
import { readAggregates } from "@/lib/product/aggregates";
import { readBovary } from "@/lib/product/bovary";
import { readCalyra } from "@/lib/product/calyra";
import { readEvents } from "@/lib/product/events";
import { SOURCES, appDb, isoDay, missingVars, sourceReady } from "@/lib/product/sources";
import type { Product, ProductResponse } from "@/lib/product/types";

export const PERIODS = [7, 14, 28];
// Les apps rafraîchissent leurs chiffres toutes les 5 minutes : inutile de les relire plus souvent.
const TTL = 5 * 60 * 1000;
// Calyra est relue directement dans sa base de production : une fois par heure suffit, la rétention ne bouge qu'une fois par jour.
const TTL_SQL = 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: Promise<Product> }>();

export function loadProduct(app: string, days: number): Promise<ProductResponse> {
  const source = SOURCES[app];
  if (!source) return Promise.resolve({ connected: false, reason: "Cette app n'envoie pas encore ses chiffres au QG." });
  if (!sourceReady(app)) return Promise.resolve({ connected: false, reason: `Variable${missingVars(app).length > 1 ? "s" : ""} Vercel manquante${missingVars(app).length > 1 ? "s" : ""} : ${missingVars(app).join(" et ")}.` });
  const key = `${app}:${days}`;
  const hit = cache.get(key);
  let value = hit && Date.now() - hit.at < (source.kind === "sql" ? TTL_SQL : TTL) ? hit.value : undefined;
  if (!value) {
    const today = isoDay(new Date());
    value = source.kind === "sql" ? readCalyra(days, today)
      : source.kind === "daily" ? readBovary(appDb(app), days, today)
      : source.kind === "aggregates" ? readAggregates(appDb(app), app, source, days, today)
      : readEvents(appDb(app), app, days, today);
    cache.set(key, { at: Date.now(), value });
    // Un échec ne reste pas en mémoire : le prochain appel réessaie.
    value.catch(() => cache.delete(key));
  }
  return value.then((p) => ({ connected: true as const, ...p }));
}
