// Confirmations et questions dans l'app, centrées, à la place de window.confirm / window.prompt.
type Demande =
  | { id: number; kind: "confirm"; message: string; ok: string; danger: boolean; resolve: (v: boolean) => void }
  | { id: number; kind: "prompt"; message: string; ok: string; defaut: string; resolve: (v: string | null) => void };

let file: Demande[] = [];
let seq = 0;
const abonnes = new Set<() => void>();
const notifier = () => abonnes.forEach((f) => f());

export function abonner(f: () => void) {
  abonnes.add(f);
  return () => void abonnes.delete(f);
}
export const courante = () => file[0] ?? null;
export function repondre(id: number, v: boolean | string | null) {
  const d = file.find((x) => x.id === id);
  if (!d) return;
  file = file.filter((x) => x.id !== id);
  if (d.kind === "confirm") d.resolve(Boolean(v));
  else d.resolve(typeof v === "string" ? v : null);
  notifier();
}

/** Demande une confirmation. Renvoie true si on clique sur le bouton d'action. */
export function confirmer(message: string, opts: { ok?: string; danger?: boolean } = {}): Promise<boolean> {
  const danger = opts.danger ?? /supprim|retir|archiv/i.test(message);
  return new Promise((resolve) => {
    file = [...file, { id: ++seq, kind: "confirm", message, ok: opts.ok ?? (danger ? "Supprimer" : "Confirmer"), danger, resolve }];
    notifier();
  });
}

/** Demande un texte. Renvoie null si on annule. */
export function demander(message: string, defaut = "", ok = "Valider"): Promise<string | null> {
  return new Promise((resolve) => {
    file = [...file, { id: ++seq, kind: "prompt", message, ok, defaut, resolve }];
    notifier();
  });
}
