import type { Product } from "@/lib/product/types";

/**
 * Titres et réponses en français, par app. Une question absente garde sa clé brute ;
 * `steps` et `paywalls` nomment les écrans et les offres ; `hide` retire les questions en double, `order` suit celui des écrans de l'onboarding.
 */
type AppLabels = { steps?: Record<string, string>; paywalls?: Record<string, string>; hide?: string[]; order?: string[]; titles: Record<string, string>; values?: Record<string, Record<string, string>> };

const LABELS: Record<string, AppLabels> = {
  spinoza: {
    steps: {
      welcome: "Accueil", language: "Langue", parole_avant_secrets: "Présentation", secrets: "Secrets", pocket: "Dans la poche",
      why: "Pourquoi la philo", texts: "Grands textes", quotations: "Citations", parole_avant_question_age: "J'ai quelques questions",
      question_age: "Âge", question_genre: "Genre", question_source: "Source", name: "Prénom", question_niveau: "Niveau",
      question_frequence: "Fréquence", question_questions: "Grandes questions", question_profil: "Profil", help: "Aide", notebook: "Carnet",
      question_themes: "Thèmes", question_envie: "Envie", question_lecture: "Lecture", parole_avant_test: "Avant le test", test: "Test des idées",
      result: "Résultat du test", lessonTalk: "Avant la leçon", lesson: "Leçon", parole_avant_dilemma: "Avant le dilemme", dilemma: "Dilemme",
      parole_avant_streak: "Avant le programme", streak: "Série de jours", question_aide: "Aide pour continuer", widget: "Widget",
      madeBy: "Qui a fait l'app", loading: "Chargement", program: "Programme", growth: "Progression", account: "Compte", thanks: "Merci",
      ready: "Prêt", offer: "Offre", splash: "Écran de fin",
    },
    paywalls: {
      onboarding: "Fin de l'onboarding", onboarding_remise: "Remise de l'onboarding", remise_24h: "Remise de 24 h", premium: "Bouton Premium",
      limite_reading: "Limite de leçons", limite_game: "Limite de jeux", limite_card: "Limite de cartes",
    },
    hide: ["nombre_idees_connues"],
    order: ["age", "genre", "source", "niveau", "frequence", "questions", "profil", "themes", "envie", "lecture", "idees_connues", "aide"],
    titles: {
      age: "Âge", genre: "Genre", source: "Comment l'app a été découverte", niveau: "Niveau en philosophie", frequence: "Se pose de grandes questions",
      questions: "Questions qu'ils se posent", profil: "Ce qui leur ressemble", themes: "Thèmes choisis", envie: "Pourquoi la philosophie",
      lecture: "Lit de la philosophie", idees_connues: "Idées déjà connues", aide: "Ce qui les aiderait à continuer",
    },
    values: {
      idees_connues: {
        cogito: "Je pense, donc je suis", caverne: "L'allégorie de la caverne", stoicisme: "Le stoïcisme", contrat: "Le contrat social",
        absurde: "L'absurde", imperatif: "L'impératif catégorique", utilitarisme: "L'utilitarisme", alienation: "L'aliénation",
        conatus: "Le conatus", panoptique: "Le panoptique", epoche: "L'épochè", wuwei: "Le wu wei",
      },
    },
  },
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
  const onboarding = p.onboarding && { ...p.onboarding, steps: p.onboarding.steps.map((s) => ({ ...s, key: l.steps?.[s.key] ?? s.key })) };
  const paywall = p.paywall && { ...p.paywall, rows: p.paywall.rows.map((r) => ({ ...r, id: l.paywalls?.[r.id] ?? r.id })) };
  return { ...p, onboarding, paywall, questions };
}
