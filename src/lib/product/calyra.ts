import "server-only";
import postgres from "postgres";
import { addDays, retentionRates, tidy } from "@/lib/product/sources";
import type { Cohort, Product, Question, RetentionKey } from "@/lib/product/types";
import { RETENTION_DAYS } from "@/lib/product/types";

/**
 * Calyra (projet Supabase « Nutria PROD ») : rien n'est créé dans sa base ni changé dans l'app.
 * Le QG s'y connecte en Postgres, dans une transaction en LECTURE SEULE, et ne ramène que des totaux.
 * - Réponses de l'onboarding : la table profiles (une ligne par compte créé).
 * - Rétention : un compte est « revenu à J+n » s'il a enregistré un repas (table meals) ce jour-là.
 * L'entonnoir et les paywalls partent dans Mixpanel : ils ne sont pas lisibles ici.
 */
const OS_PROJECT_REF = "mbikecieskoobeizixig"; // projet de l'OS : jamais ici

type AnswerRow = { k: string; v: string | null; n: number };
type CohortRow = { day: string; size: number } & Record<RetentionKey, number>;

const TITLES: Record<string, string> = {
  discovery_source: "Comment l'app a été découverte", goal: "Objectif", weight_change: "Kilos à perdre ou à prendre",
  gender: "Genre", age: "Âge", activity_level: "Activité physique", diet_preference: "Régime", app_experience: "A déjà utilisé une app de calories",
};
const LABELS: Record<string, Record<string, string>> = {
  discovery_source: { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", family_friends: "Famille et amis", tv: "TV", x: "X", other: "Autre" },
  goal: { lose: "Perdre du poids", gain: "Prendre du poids", maintain: "Garder son poids" },
  weight_change: { "-20": "Perdre 20 kg ou plus", "-10": "Perdre 10 à 20 kg", "-5": "Perdre 5 à 10 kg", "-1": "Perdre 1 à 5 kg", "0": "Moins de 1 kg", "1": "Prendre 1 à 5 kg", "5": "Prendre 5 à 10 kg", "10": "Prendre 10 kg ou plus" },
  gender: { male: "Homme", female: "Femme", "prefer-not-to-say": "Ne se prononce pas" },
  age: { "00": "Moins de 18 ans", "18": "18 à 24 ans", "25": "25 à 34 ans", "35": "35 à 44 ans", "45": "45 à 54 ans", "55": "55 ans et plus" },
  activity_level: { sedentary: "Sédentaire", "lightly-active": "Peu actif", active: "Actif", "very-active": "Très actif", "extremely-active": "Extrêmement actif" },
  diet_preference: { standard: "Classique", vegetarian: "Végétarien", vegan: "Végan", pescatarian: "Pescétarien", gluten_free: "Sans gluten" },
  app_experience: { yes: "Oui", no: "Non" },
};
/** Ordre d'affichage : celui des écrans de l'onboarding. Les tranches gardent leur ordre naturel. */
const ORDER = Object.keys(TITLES);
const RANGES = new Set(["weight_change", "age"]);

export const calyraUrl = () => (process.env.APPDB_CALYRA_DB_URL ?? "").trim();

export async function readCalyra(days: number, today: string): Promise<Product> {
  const url = calyraUrl();
  if (!url) throw new Error("APPDB_CALYRA_DB_URL manquante");
  if (url.includes(OS_PROJECT_REF)) throw new Error("Refusé : c'est la base de l'OS.");
  const from = addDays(today, -(days - 1));
  const end = addDays(today, 1);
  const since = addDays(today, -45);
  // Pooler Supabase en mode transaction : pas de requêtes préparées.
  const sql = postgres(url, { prepare: false, max: 1, idle_timeout: 5, connect_timeout: 15, ssl: "require" });
  try {
    const [answers, cohortRows] = await sql.begin("read only", async (tx) => {
      await tx`set local statement_timeout = '30s'`;
      const a = await tx<AnswerRow[]>`
        with p as (
          select goal, gender, activity_level, diet_preference, app_experience, discovery_source, birthdate, weight_kg, goal_weight_kg, created_at
          from profiles where created_at >= ${from}::date::timestamptz and created_at < ${end}::date::timestamptz
        )
        select 'discovery_source' as k, discovery_source as v, count(*)::int as n from p where discovery_source is not null group by 2
        union all select 'goal', goal, count(*)::int from p where goal is not null group by 2
        union all select 'weight_change',
          case when goal_weight_kg - weight_kg <= -20 then '-20' when goal_weight_kg - weight_kg <= -10 then '-10' when goal_weight_kg - weight_kg <= -5 then '-5'
               when goal_weight_kg - weight_kg < -1 then '-1' when goal_weight_kg - weight_kg <= 1 then '0' when goal_weight_kg - weight_kg < 5 then '1'
               when goal_weight_kg - weight_kg < 10 then '5' else '10' end, count(*)::int
          from p where goal_weight_kg is not null and weight_kg is not null group by 2
        union all select 'gender', gender, count(*)::int from p where gender is not null group by 2
        union all select 'age', case when a < 18 then '00' when a < 25 then '18' when a < 35 then '25' when a < 45 then '35' when a < 55 then '45' else '55' end, count(*)::int
          from (select extract(year from age(created_at, birthdate::timestamptz))::int as a from p where birthdate is not null) x group by 2
        union all select 'activity_level', activity_level, count(*)::int from p where activity_level is not null group by 2
        union all select 'diet_preference', trim(d), count(*)::int from p, unnest(string_to_array(diet_preference, ',')) d where diet_preference is not null group by 2
        union all select 'diet_preference', null, count(*)::int from p where diet_preference is not null
        union all select 'app_experience', app_experience, count(*)::int from p where app_experience is not null group by 2
        union all select '__day', ((created_at at time zone 'utc')::date)::text, count(*)::int from p group by 2
        union all select '__updated', max(created_at)::text, 0 from p`;
      // Les cohortes des 45 derniers jours pleins, quelle que soit la période : il en faut 30 pour connaître J30.
      const c = await tx<CohortRow[]>`
        with c as (
          select id, (created_at at time zone 'utc')::date as d from profiles
          where created_at >= ${since}::date::timestamptz and created_at < ${today}::date::timestamptz
        ),
        u as (
          select m.user_id, bool_or(x.n = 1) as r1, bool_or(x.n = 3) as r3, bool_or(x.n = 7) as r7, bool_or(x.n = 14) as r14, bool_or(x.n = 30) as r30
          from c join meals m on m.user_id = c.id
          cross join lateral (select (m.created_at at time zone 'utc')::date - c.d as n) x
          where m.logged_at >= (${since}::date - 1)::timestamptz and x.n in (1, 3, 7, 14, 30)
          group by m.user_id
        )
        select c.d::text as day, count(*)::int as size,
          (count(*) filter (where u.r1))::int as d1, (count(*) filter (where u.r3))::int as d3, (count(*) filter (where u.r7))::int as d7,
          (count(*) filter (where u.r14))::int as d14, (count(*) filter (where u.r30))::int as d30
        from c left join u on u.user_id = c.id
        group by c.d order by c.d desc`;
      return [a, c] as const;
    });
    return buildCalyra(days, today, [...answers], [...cohortRows]);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export function buildCalyra(days: number, today: string, answers: AnswerRow[], cohortRows: CohortRow[]): Product {
  const from = addDays(today, -(days - 1));
  const byKey = new Map<string, { answered: number | null; options: { value: string; users: number }[] }>();
  for (const r of answers) {
    if (r.k.startsWith("__")) continue;
    const q = byKey.get(r.k) ?? { answered: null, options: [] };
    if (r.v === null) q.answered = r.n;
    else q.options.push({ value: r.v, users: r.n });
    byKey.set(r.k, q);
  }
  const questions: Question[] = ORDER.filter((k) => byKey.has(k)).map((key) => {
    const q = byKey.get(key)!;
    const sum = q.options.reduce((a, o) => a + o.users, 0);
    const labels = LABELS[key] ?? {};
    // Les tranches restent dans l'ordre croissant ; les autres questions sont triées par nombre de réponses.
    const options = RANGES.has(key) ? [...q.options].sort((a, b) => Number(a.value) - Number(b.value)) : [...q.options].sort((a, b) => b.users - a.users);
    const out = { key, title: TITLES[key], answered: q.answered ?? sum, multi: q.answered !== null && sum > q.answered, options: options.map((o) => ({ value: labels[o.value] ?? o.value, users: o.users })) };
    return RANGES.has(key) ? out : tidy(out);
  });

  const perDay = new Map(answers.filter((r) => r.k === "__day" && r.v).map((r) => [r.v!, r.n]));
  const signups = [];
  for (let d = from; d <= today; d = addDays(d, 1)) signups.push({ day: d, n: perDay.get(d) ?? 0 });
  const updated = answers.find((r) => r.k === "__updated")?.v ?? null;

  const cohorts: Cohort[] = cohortRows.map((r) => ({
    day: r.day, size: r.size,
    ...(Object.fromEntries(RETENTION_DAYS.map((n) => [`d${n}`, addDays(r.day, n) < today ? r[`d${n}`] : null])) as Record<RetentionKey, number | null>),
  }));

  return {
    app: "calyra", days, from, to: today, unit: "comptes",
    updated_at: updated ? new Date(updated).toISOString() : null,
    onboarding: null, paywall: null,
    signups: { total: signups.reduce((a, s) => a + s.n, 0), daily: signups },
    questions,
    retention: { cohorts, rates: retentionRates(cohorts) },
  };
}
