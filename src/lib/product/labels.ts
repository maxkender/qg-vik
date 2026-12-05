import type { Product } from "@/lib/product/types";

/**
 * Titres et réponses en français, par app. Une question absente garde sa clé brute ;
 * `hide` retire les questions en double, `order` suit celui des écrans de l'onboarding.
 */
type AppLabels = { hide?: string[]; order?: string[]; titles: Record<string, string>; values?: Record<string, Record<string, string>> };

const LABELS: Record<string, AppLabels> = {
  calyra: {
    // `goal` simplifie `goal_focus` en trois valeurs pour le calcul des calories (healthy → maintain, muscle → gain).
    hide: ["goal"],
    order: ["goal_focus", "gender", "activity_level", "height_cm", "weight_kg", "birthdate", "goal_weight_kg", "weekly_pace_kg", "pace_daily_calories", "obstacles", "diet_preference", "discovery_source", "unit"],
    titles: {
      goal_focus: "Objectif", gender: "Genre", activity_level: "Activité physique", height_cm: "Taille (cm)", weight_kg: "Poids (kg)",
      birthdate: "Âge", goal_weight_kg: "Poids visé (kg)", weekly_pace_kg: "Rythme visé (kg par semaine)", pace_daily_calories: "Calories par jour visées",
      obstacles: "Ce qui les freine", diet_preference: "Régime", discovery_source: "Comment l'app a été découverte", unit: "Unité de poids",
    },
    values: {
      goal_focus: { lose: "Perdre du poids", healthy: "Être en meilleure santé", gain: "Prendre du poids", muscle: "Prendre du muscle" },
      gender: { male: "Homme", female: "Femme", "prefer-not-to-say": "Ne se prononce pas" },
      activity_level: { sedentary: "Sédentaire", "lightly-active": "Peu actif", active: "Actif", "very-active": "Très actif", "extremely-active": "Extrêmement actif" },
      obstacles: { regularity: "Manque de régularité", unhealthyHabits: "Mauvaises habitudes", lackSupport: "Manque de soutien", busySchedule: "Emploi du temps chargé", lackInspiration: "Manque d'idées de repas" },
      diet_preference: { standard: "Classique", vegetarian: "Végétarien", vegan: "Végan", pescatarian: "Pescétarien", gluten_free: "Sans gluten" },
      discovery_source: { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", family_friends: "Famille et amis", tv: "TV", x: "X", other: "Autre" },
      unit: { kg: "Kilos", lbs: "Livres" },
    },
  },
};

// Une réponse à plusieurs choix peut arriver en un seul texte (« vegan,vegetarian ») : chaque morceau est traduit.
const label = (l: AppLabels, key: string, value: string) =>
  l.values?.[key]?.[value] ?? (value.includes(",") ? value.split(",").map((v) => l.values?.[key]?.[v.trim()] ?? v.trim()).join(" + ") : value);

export function applyLabels(p: Product): Product {
  const l = LABELS[p.app];
  if (!l) return p;
  const rank = (key: string) => { const i = l.order?.indexOf(key) ?? -1; return i < 0 ? Infinity : i; };
  const questions = p.questions
    .filter((q) => !l.hide?.includes(q.key))
    .map((q) => ({ ...q, title: l.titles[q.key] ?? q.title, options: q.options.map((o) => ({ ...o, value: label(l, q.key, o.value) })) }))
    .sort((a, b) => rank(a.key) - rank(b.key));
  return { ...p, questions };
}
