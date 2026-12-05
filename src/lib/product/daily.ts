import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, readAll, retentionRates, sum, tidy } from "@/lib/product/sources";
import type { Cohort, Product, Question, RetentionKey } from "@/lib/product/types";
import { RETENTION_DAYS } from "@/lib/product/types";

/**
 * Bovary (repo Vocabulary) et Calyra (repo nutria) : l'app range ses chiffres par jour (UTC), rafraîchis toutes les heures par pg_cron.
 * LECTURE SEULE de daily_onboarding_stats, daily_cohort_retention et daily_paywall_stats.
 * Les lignes sont détaillées par langue apprise et par version : on les additionne ici.
 * Une étape s'appelle « NN nom » (NN = sa place dans l'onboarding).
 */
type Stat = { day: string; kind: "step" | "answered" | "answer" | "completed" | "back"; key: string; value: string; installs: number; updated_at: string };
type CohortRow = { cohort_day: string; installs: number } & Record<RetentionKey, number>;
type PaywallStat = { paywall: string; viewers: number; purchases_started: number; buyers: number };

const parseStep = (key: string) => {
  const m = key.match(/^(\d+) (.*)$/);
  return m ? { index: Number(m[1]), name: m[2] } : { index: Infinity, name: key };
};

export async function readDaily(db: SupabaseClient, app: string, days: number, today: string): Promise<Product> {
  const from = addDays(today, -(days - 1));
  const dayList: string[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) dayList.push(d);
  const readDay = (d: string) => readAll<Stat>((a, b, count) => db.from("daily_onboarding_stats")
    .select("day, kind, key, value, installs, updated_at", count ? { count: "exact" } : undefined).eq("day", d).neq("kind", "back")
    .order("language").order("app_version").order("kind").order("key").order("value").range(a, b), "onboarding");
  const readStats = async () => {
    const out: Stat[] = [];
    for (let i = 0; i < dayList.length; i += 6) out.push(...(await Promise.all(dayList.slice(i, i + 6).map(readDay))).flat());
    return out;
  };
  const [stats, cohortRows, paywalls] = await Promise.all([
    readStats(),
    // 45 jours de cohortes, quelle que soit la période : il en faut 30 pour connaître J30.
    readAll<CohortRow>((a, b, count) => db.from("daily_cohort_retention").select("cohort_day, installs, d1, d3, d7, d14, d30", count ? { count: "exact" } : undefined)
      .gte("cohort_day", addDays(today, -45)).lt("cohort_day", today).order("cohort_day", { ascending: false }).order("language").range(a, b), "rétention"),
    readAll<PaywallStat>((a, b, count) => db.from("daily_paywall_stats").select("paywall, viewers, purchases_started, buyers", count ? { count: "exact" } : undefined).gte("day", from)
      .order("day").order("language").order("app_version").order("source").order("paywall").range(a, b), "paywall"),
  ]);
  return buildDaily(app, days, today, stats, cohortRows, paywalls);
}

export function buildDaily(app: string, days: number, today: string, stats: Stat[], cohortRows: CohortRow[], paywalls: PaywallStat[]): Product {
  const from = addDays(today, -(days - 1));
  // Étapes : par nom, à la plus petite place où on les a vues (une version peut en avoir ajouté ou déplacé).
  const steps = new Map<string, { users: number; index: number }>();
  const byDay = new Map<string, { started: number; completed: number }>();
  const answered = new Map<string, number>();
  const options = new Map<string, Map<string, number>>();
  // Onboardings démarrés d'un jour : l'écran le plus vu ce jour-là. Le premier écran ne suffit pas :
  // une personne qui reprend son onboarding en cours de route ne le revoit pas.
  const perDayStep = new Map<string, Map<string, number>>();
  for (const s of stats) {
    const d = byDay.get(s.day) ?? { started: 0, completed: 0 };
    byDay.set(s.day, d);
    if (s.kind === "step") {
      const { index, name } = parseStep(s.key);
      const x = steps.get(name) ?? { users: 0, index };
      x.users += s.installs; x.index = Math.min(x.index, index);
      steps.set(name, x);
      const m = perDayStep.get(s.day) ?? new Map<string, number>();
      m.set(name, (m.get(name) ?? 0) + s.installs);
      perDayStep.set(s.day, m);
    } else if (s.kind === "completed") {
      d.completed += s.installs;
    } else if (s.kind === "answered") {
      answered.set(s.key, (answered.get(s.key) ?? 0) + s.installs);
    } else if (s.kind === "answer") {
      const o = options.get(s.key) ?? new Map<string, number>();
      o.set(s.value, (o.get(s.value) ?? 0) + s.installs);
      options.set(s.key, o);
    }
  }
  for (const [day, m] of perDayStep) byDay.get(day)!.started = Math.max(0, ...m.values());
  const ordered = [...steps.entries()].sort((a, b) => a[1].index - b[1].index || b[1].users - a[1].users);
  const rank = (key: string) => { const i = ordered.findIndex(([name]) => name === key); return i < 0 ? Infinity : i; };
  const questions: Question[] = [...options.entries()].map(([key, o]) => {
    const list = [...o.entries()].map(([value, users]) => ({ value, users }));
    const n = answered.get(key) ?? sum(list, (x) => x.users);
    return tidy({ key, answered: n, multi: sum(list, (x) => x.users) > n * 1.02, options: list });
  }).sort((a, b) => rank(a.key) - rank(b.key) || b.answered - a.answered);

  // Une ligne par jour et par langue : on additionne les langues.
  const merged = new Map<string, CohortRow>();
  for (const r of cohortRows) {
    const m = merged.get(r.cohort_day) ?? { cohort_day: r.cohort_day, installs: 0, d1: 0, d3: 0, d7: 0, d14: 0, d30: 0 };
    m.installs += r.installs;
    for (const n of RETENTION_DAYS) m[`d${n}`] += r[`d${n}`];
    merged.set(r.cohort_day, m);
  }
  const cohorts: Cohort[] = [...merged.values()].filter((r) => r.installs > 0).sort((a, b) => b.cohort_day.localeCompare(a.cohort_day)).map((r) => ({
    day: r.cohort_day, size: r.installs,
    ...(Object.fromEntries(RETENTION_DAYS.map((n) => [`d${n}`, addDays(r.cohort_day, n) < today ? r[`d${n}`] : null])) as Record<RetentionKey, number | null>),
  }));

  const pw = new Map<string, { viewers: number; started: number; buyers: number }>();
  for (const p of paywalls) {
    const x = pw.get(p.paywall) ?? { viewers: 0, started: 0, buyers: 0 };
    x.viewers += p.viewers; x.started += p.purchases_started; x.buyers += p.buyers;
    pw.set(p.paywall, x);
  }
  const rows = [...pw.entries()].map(([id, x]) => ({ id, ...x })).sort((a, b) => b.viewers - a.viewers);
  const daily = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, d]) => ({ day, ...d }));
  const started = sum(daily, (d) => d.started);

  return {
    app, days, from, to: today, unit: "installs",
    updated_at: stats.reduce<string | null>((m, s) => (m === null || s.updated_at > m ? s.updated_at : m), null),
    onboarding: { started, completed: sum(daily, (d) => d.completed), steps: ordered.map(([key, x]) => ({ key, users: x.users })), daily },
    questions,
    retention: { cohorts, rates: retentionRates(cohorts) },
    paywall: { viewers: sum(rows, (r) => r.viewers), started: sum(rows, (r) => r.started), buyers: sum(rows, (r) => r.buyers), rows },
  };
}
