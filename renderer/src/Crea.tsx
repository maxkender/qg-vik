import { AbsoluteFill, Audio, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS, type Plan } from "../../src/lib/gen/recipe";
import type { CreaProps } from "./Root";
import { CenteredText } from "./styles/CenteredText";
import { LockScreen } from "./styles/LockScreen";
import { Background } from "./styles/Background";
import { HomeScreen } from "./styles/HomeScreen";
import { Montage } from "./styles/Montage";
import { Demo } from "./styles/Demo";
import { Story } from "./styles/Story";
import { Tweet } from "./styles/Tweet";
import { Reaction } from "./styles/Reaction";
import { Outro } from "./styles/Outro";
import { PlanCtx } from "./styles/insta";

const FADE = 8;

function PlanView({ plan, props, first, start }: { plan: Plan; props: CreaProps; first: boolean; start: number }) {
  const frame = useCurrentFrame();
  // Fondu d'entrée entre deux plans (le premier plan arrive tout de suite).
  const opacity = first ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  const frames = Math.round(plan.duree * FPS);
  // Taille du texte choisie pour ce plan dans l'éditeur, sinon celle de toute la créa.
  const rg = plan.texte_taille != null ? { ...(props.texte ?? {}), taille: plan.texte_taille } : props.texte;
  return (
    <PlanCtx.Provider value={{ y: plan.texte_y, vitesse: plan.vitesse ?? 1 }}>
    <AbsoluteFill style={{ opacity }}>
      {plan.style === "centered_text" && <CenteredText fond={plan.fond} anim={plan.anim} frames={frames} texte={plan.textes.texte ?? ""} reglage={rg} />}
      {plan.style === "lockscreen" && <LockScreen fond={plan.fond} anim={plan.anim} frames={frames} date={props.date} heure={props.heure} mot={plan.textes.mot ?? ""} definition={plan.textes.definition ?? ""} oeuvres={plan.oeuvres} />}
      {plan.style === "homescreen" && <HomeScreen fond={plan.fond} frames={frames} heure={props.heure} langue={props.langue} oeuvres={plan.oeuvres ?? []} jours={plan.jours ?? []} app={plan.app ?? { nom: "", icone: null, widget: "" }} plaque={plan.plaque} />}
      {plan.style === "montage" && <Montage oeuvres={plan.oeuvres ?? []} frames={frames} start={start} beats={props.beats ?? []} texte={plan.textes.texte ?? ""} reglage={rg} look={plan.look} />}
      {plan.style === "demo" && plan.video && <Demo video={plan.video} sequences={plan.sequences} fil={plan.fil} filmee={plan.filmee} filmeeDebut={plan.filmee_debut} variante={plan.variante} debut={plan.debut ?? 0} fond={plan.fond.type === "image" ? plan.fond.url : null} frames={frames} texte={plan.textes.texte ?? ""} points={plan.points ?? []} start={start} beats={props.beats ?? []} reglage={rg} />}
      {plan.style === "story" && <Story fond={plan.fond} oeuvres={plan.oeuvres} frames={frames} texte={plan.textes.texte ?? ""} reglage={rg} />}
      {plan.style === "tweet" && <Tweet fond={plan.fond} frames={frames} texte={plan.textes.texte ?? ""} pseudo={plan.pseudo ?? plan.textes.pseudo ?? ""} icone={plan.icone ?? null} />}
      {plan.style === "reaction" && <Reaction fond={plan.fond} debut={plan.debut ?? 0} frames={frames} texte={plan.textes.texte ?? ""} bulle={plan.bulle} position={rg?.position ?? plan.position} reglage={rg} />}
      {plan.style === "outro" && <Outro fond={plan.fond} oeuvres={plan.oeuvres ?? []} frames={frames} app={plan.app ?? { nom: "", icone: null }} texte={plan.textes.texte ?? ""} sous={plan.textes.sous ?? ""} />}
      {plan.style === "image" && <Background fond={plan.fond} anim={plan.anim} frames={frames} />}
    </AbsoluteFill>
    </PlanCtx.Provider>
  );
}

/** Une créa : les plans de la recette les uns après les autres, et la musique avec un fondu de fin. */
export function Crea(props: CreaProps) {
  const { durationInFrames } = useVideoConfig();
  let from = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {props.plans.map((plan, i) => {
        const frames = Math.round(plan.duree * FPS);
        const start = from;
        from += frames;
        return (
          <Sequence key={i} from={start} durationInFrames={frames + (i < props.plans.length - 1 ? FADE : 0)}>
            <PlanView plan={plan} props={props} first={i === 0} start={start / FPS} />
          </Sequence>
        );
      })}
      {props.musique && (
        <Audio
          src={props.musique}
          // Un son plus court que la vidéo repart du début au lieu de laisser un blanc.
          loop
          // Avec une voix-off, la musique passe en fond.
          volume={(f) => interpolate(f, [0, 10, durationInFrames - FPS, durationInFrames], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) * (props.voix ? 0.22 : 0.8)}
        />
      )}
      {props.voix && <Sequence from={Math.round(0.3 * FPS)}><Audio src={props.voix} volume={1} /></Sequence>}
    </AbsoluteFill>
  );
}
