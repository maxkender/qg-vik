import {
  Activity, Calendar, Crosshair, Hammer, CalendarCheck, CalendarClock, Filter, Gauge, HeartPulse, LayoutGrid, Megaphone, Timer,
  Images, CalendarDays, CalendarRange, ChartColumn, Columns3, ListTodo, Milestone, Receipt, Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; key?: string };

export const NAV_PLANNING: NavItem[] = [
  { href: "/", label: "À faire", icon: ListTodo, key: "1" },
  { href: "/journee", label: "Ma journée", icon: CalendarCheck },
  { href: "/calendrier", label: "Calendrier", icon: CalendarClock },
  { href: "/temps", label: "Productivité", icon: Timer },
  { href: "/semaine", label: "Semaine", icon: Activity },
  { href: "/horizons", label: "Horizons", icon: Columns3, key: "2" },
  { href: "/jours", label: "Jours", icon: CalendarDays, key: "3" },
  { href: "/semaines", label: "Semaines", icon: CalendarRange, key: "4" },
  { href: "/mois", label: "Mois", icon: Calendar, key: "5" },
  { href: "/annees", label: "Années", icon: Milestone, key: "6" },
];

export const NAV_PILOTAGE: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: ChartColumn, key: "7" },
  { href: "/apps", label: "Apps", icon: LayoutGrid },
  { href: "/developpement", label: "Développement", icon: Hammer },
  { href: "/pubs", label: "Pubs", icon: Megaphone },
  { href: "/concurrents", label: "Concurrents", icon: Crosshair },
  { href: "/produit", label: "Produit", icon: Filter },
  { href: "/control", label: "Control", icon: Gauge },
  { href: "/depenses", label: "Dépenses", icon: Receipt, key: "8" },
  { href: "/ressources", label: "Ressources", icon: Images },
  { href: "/sante", label: "Santé de l'agent", icon: HeartPulse },
];

export const NAV_EQUIPE: NavItem[] = [
  { href: "/profils", label: "Profils", icon: Users },
];

export const NAV_ALL = [...NAV_PLANNING, ...NAV_PILOTAGE, ...NAV_EQUIPE];
