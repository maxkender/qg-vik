import { AbsoluteFill, Audio, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS, type Plan } from "../../src/lib/gen/recipe";
import type { CreaProps } from "./Root";
import { CenteredText } from "./styles/CenteredText";
import { LockScreen } from "./styles/LockScreen";
import { Background } from "./styles/Background";
import { HomeScreen } from "./styles/HomeScreen";

const FADE = 8;

function PlanView({ plan, props, first }: { plan: Plan; props: CreaProps; first: boolean }) {
  const frame = useCurrentFrame();
  // Fondu d'entrée entre deux plans (le premier plan arrive tout de suite).
  const opacity = first ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  const frames = Math.round(plan.duree * FPS);
  return (
    <AbsoluteFill style={{ opacity }}>
      {plan.style === "centered_text" && <CenteredText fond={plan.fond} anim={plan.anim} frames={frames} texte={plan.textes.texte ?? ""} />}
      {plan.style === "lockscreen" && <LockScreen fond={plan.fond} anim={plan.anim} frames={frames} date={props.date} heure={props.heure} mot={plan.textes.mot ?? ""} definition={plan.textes.definition ?? ""} />}
      {plan.style === "homescreen" && <HomeScreen fond={plan.fond} frames={frames} heure={props.heure} langue={props.langue} oeuvres={plan.oeuvres ?? []} jours={plan.jours ?? []} app={plan.app ?? { nom: "", icone: null, widget: "" }} />}
      {plan.style === "image" && <Background fond={plan.fond} anim={plan.anim} frames={frames} />}
    </AbsoluteFill>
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
            <PlanView plan={plan} props={props} first={i === 0} />
          </Sequence>
        );
      })}
      {props.musique && (
        <Audio
          src={props.musique}
          volume={(f) => interpolate(f, [0, 10, durationInFrames - FPS, durationInFrames], [0, 0.8, 0.8, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
        />
      )}
    </AbsoluteFill>
  );
}
