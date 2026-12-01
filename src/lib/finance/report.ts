/**
 * Rentabilité : ce que les stores reversent (proceeds RevenueCat) moins le coût des posteurs (OS).
 * Fonction pure. Une donnée absente reste null : pas de marge inventée quand le coût manque.
 */
import type { OsSnapshot } from "@/lib/apps/types";

export type RcDay = { date: string; app: string; revenue: number | null; proceeds: number | null };
export type OsDay = { date: string; app: string; os: OsSnapshot | null };
export type CountryWeek = { week: string; app: string; country: string; country_name: string | null; revenue: number | null; proceeds: number | null };
export type WeekRow = {
  week: string; label: string;
  gross: number | null; proceeds: number | null; cost: number | null; margin: number | null;
  accounts: number | null; views: number | null;
  /** Ce qu'un compte rapporte (proceeds) et coûte, par semaine. */
  perAccount: number | null; costPerAccount: number | null;
};
export type Verdict = "Ajouter des posteurs" | "Garder" | "Couper ou corriger" | "À ouvrir" | "Sans posteur";
export type CountryRow = {
  code: string; name: string;
  /** Moyennes par semaine sur les 4 dernières semaines pleines. */
  proceeds: number; cost: number | null; margin: number | null;
  accounts: number | null; roi: number | null; perAccount: number | null; verdict: Verdict;
};
export type Scope = {
  key: string; name: string;
  weeks: WeekRow[];
  last: WeekRow | null; previous: WeekRow | null;
  /** Part du chiffre d'affaires réellement reversée, sur 4 semaines. */
  takeRate: number | null;
  countries: CountryRow[];
  /** Entre le début et la fin de la période : ce que chaque compte ajouté a rapporté et coûté par semaine. */
  marginal: { accounts: number; proceeds: number; perAddedAccount: number; costPerAccount: number | null; from: string; to: string } | null;
};
export type FinanceReport = { scopes: Scope[]; usdToEur: number; lastWeek: string | null; proceedsReady: boolean };

const DAY = 864e5;
const add = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const mondayOf = (day: string) => add(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const weekLabel = (monday: string) => {
  const t = new Date(new Date(`${monday}T00:00:00Z`).getTime() + 3 * DAY);
  const first = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return `S${1 + Math.round(((t.getTime() - first.getTime()) / DAY - 3 + ((first.getUTCDay() + 6) % 7)) / 7)}`;
};
const r2 = (v: number) => Math.round(v * 100) / 100;
const total = (values: (number | null)[]) => { const v = values.filter((x): x is number => x !== null); return v.length ? r2(v.reduce((a, x) => a + x, 0)) : null; };
const FR = new Intl.DisplayNames(["fr"], { type: "region" });
const countryName = (code: string, fallback: string | null) => { try { return (/^[A-Z]{2}$/.test(code) && FR.of(code)) || fallback || code; } catch { return fallback || code; } };

export function verdictOf(roi: number | null, accounts: number | null, proceeds: number): Verdict {
  if (!accounts) return proceeds >= 100 ? "À ouvrir" : "Sans posteur";
  if (roi === null) return "Garder";
  return roi >= 3 ? "Ajouter des posteurs" : roi >= 1 ? "Garder" : "Couper ou corriger";
}

export function buildFinance(input: { apps: { slug: string; name: string }[]; rc: RcDay[]; os: OsDay[]; countries: CountryWeek[]; today: string; usdToEur: number }): FinanceReport {
  const { usdToEur, today } = input;
  const thisMonday = mondayOf(today);
  const mondays = [8, 7, 6, 5, 4, 3, 2, 1].map((i) => add(thisMonday, -7 * i));
  const last4 = mondays.slice(-4);

  const scope = (key: string, name: string, slugs: string[]): Scope => {
    const mine = new Set(slugs);
    const weeks: WeekRow[] = mondays.map((week) => {
      const end = add(week, 6);
      const days = input.rc.filter((r) => mine.has(r.app) && r.date >= week && r.date <= end);
      // L'état de l'OS pour la semaine : le relevé de son dimanche (ou le dernier de la semaine), par app.
      const snaps = slugs.map((slug) => input.os.filter((o) => o.app === slug && o.os && o.date >= week && o.date <= end).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.os ?? null).filter((s): s is OsSnapshot => s !== null);
      const proceeds = total(days.map((d) => d.proceeds)), gross = total(days.map((d) => d.revenue));
      const usd = total(snaps.map((s) => s.cost_usd));
      const cost = usd === null ? null : r2(usd * usdToEur);
      const accounts = total(snaps.map((s) => s.accounts)), views = total(snaps.map((s) => s.views));
      return { week, label: weekLabel(week), gross, proceeds, cost, margin: proceeds !== null && cost !== null ? r2(proceeds - cost) : null, accounts, views, perAccount: proceeds !== null && accounts ? proceeds / accounts : null, costPerAccount: cost !== null && accounts ? cost / accounts : null };
    });

    // ---- pays : moyenne par semaine sur 4 semaines
    const cw = input.countries.filter((c) => mine.has(c.app) && last4.includes(c.week));
    const osCountry = new Map<string, { cost: number; accounts: number; weeks: Set<string> }>();
    for (const week of last4) {
      for (const slug of slugs) {
        const snap = input.os.filter((o) => o.app === slug && o.os && o.date >= week && o.date <= add(week, 6)).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.os;
        for (const c of snap?.countries ?? []) {
          const cur = osCountry.get(c.code) ?? { cost: 0, accounts: 0, weeks: new Set<string>() };
          cur.cost += (c.cost_usd ?? 0) * usdToEur;
          // Comptes : ceux de la dernière semaine connue.
          if (week === last4.at(-1)) cur.accounts += c.accounts ?? 0;
          cur.weeks.add(week);
          osCountry.set(c.code, cur);
        }
      }
    }
    const rcWeeks = new Set(cw.map((c) => c.week)).size || 1;
    const osWeeks = Math.max(1, ...[...osCountry.values()].map((c) => c.weeks.size));
    const codes = new Set([...cw.map((c) => c.country), ...osCountry.keys()]);
    const countries: CountryRow[] = [...codes].map((code) => {
      const rows = cw.filter((c) => c.country === code);
      const proceeds = r2(rows.reduce((a, c) => a + (c.proceeds ?? 0), 0) / rcWeeks);
      const os = osCountry.get(code);
      const cost = os ? r2(os.cost / osWeeks) : null;
      const accounts = os ? os.accounts : null;
      const roi = cost ? proceeds / cost : null;
      return { code, name: countryName(code, rows[0]?.country_name ?? null), proceeds, cost, margin: cost === null ? null : r2(proceeds - cost), accounts, roi, perAccount: accounts ? proceeds / accounts : null, verdict: verdictOf(roi, accounts, proceeds) };
    }).filter((c) => c.proceeds > 0 || (c.accounts ?? 0) > 0).sort((a, b) => (b.margin ?? b.proceeds) - (a.margin ?? a.proceeds));

    const full = weeks.filter((w) => w.proceeds !== null && w.accounts);
    const first = full[0], lastFull = full.at(-1);
    const marginal = first && lastFull && lastFull.accounts! - first.accounts! >= 5
      ? { accounts: lastFull.accounts! - first.accounts!, proceeds: r2(lastFull.proceeds! - first.proceeds!), perAddedAccount: (lastFull.proceeds! - first.proceeds!) / (lastFull.accounts! - first.accounts!), costPerAccount: lastFull.costPerAccount, from: first.label, to: lastFull.label }
      : null;
    const g4 = total(weeks.slice(-4).map((w) => (w.proceeds !== null ? w.gross : null))), p4 = total(weeks.slice(-4).map((w) => w.proceeds));
    return { key, name, weeks, last: weeks.at(-1) ?? null, previous: weeks.at(-2) ?? null, takeRate: g4 && p4 !== null ? p4 / g4 : null, countries, marginal };
  };

  const scopes = [scope("all", "Toutes les apps", input.apps.map((a) => a.slug)), ...input.apps.map((a) => scope(a.slug, a.name, [a.slug]))];
  return { scopes, usdToEur, lastWeek: mondays.at(-1) ?? null, proceedsReady: input.rc.some((r) => r.proceeds !== null) };
}
