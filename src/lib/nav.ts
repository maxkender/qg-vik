import {
  Activity, Calendar, Crosshair, Hammer, CalendarCheck, CalendarClock, Filter, Gauge, HeartPulse, LayoutGrid, Megaphone, Timer,
  Images, Inbox, CalendarDays, CalendarRange, ChartColumn, Columns3, ListTodo, Milestone, Receipt, Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; key?: string };
export type NavEntry = NavItem | { label: string; icon: LucideIcon; children: NavItem[] };
export type NavSection = { label: string; items: NavEntry[] };

export const TIMELINES: NavItem[] = [
  { href: "/horizons", label: "Horizons", icon: Columns3, key: "2" },
  { href: "/jours", label: "Jours", icon: CalendarDays, key: "3" },
  { href: "/semaines", label: "Semaines", icon: CalendarRange, key: "4" },
  { href: "/mois", label: "Mois", icon: Calendar, key: "5" },
  { href: "/annees", label: "Années", icon: Milestone, key: "6" },
];

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Planning",
    items: [
      { href: "/", label: "À faire", icon: ListTodo, key: "1" },
      { href: "/journee", label: "Ma journée", icon: CalendarCheck },
      { href: "/calendrier", label: "Calendrier", icon: CalendarClock },
      { href: "/temps", label: "Productivité", icon: Timer },
      { href: "/semaine", label: "Semaine", icon: Activity },
      { label: "Timelines", icon: Columns3, children: TIMELINES },
    ],
  },
  {
    label: "Data",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: ChartColumn, key: "7" },
      { href: "/depenses", label: "Dépenses", icon: Receipt, key: "8" },
      { href: "/control", label: "Control", icon: Gauge },
      { href: "/sante", label: "Santé de l'agent", icon: HeartPulse },
    ],
  },
  {
    label: "Produit",
    items: [
      { href: "/apps", label: "Apps", icon: LayoutGrid },
      { href: "/developpement", label: "Développement", icon: Hammer },
      { href: "/produit", label: "Produit", icon: Filter },
    ],
  },
  {
    label: "Marketing",
    items: [
      { href: "/pubs", label: "Pubs", icon: Megaphone },
      { href: "/concurrents", label: "Concurrents", icon: Crosshair },
      { href: "/ressources", label: "Ressources", icon: Images },
    ],
  },
  { label: "Équipe", items: [{ href: "/candidatures", label: "Candidatures", icon: Inbox }, { href: "/profils", label: "Profils", icon: Users }] },
];

export const NAV_ALL: NavItem[] = NAV_SECTIONS.flatMap((s) => s.items.flatMap((i) => ("children" in i ? i.children : [i])));
