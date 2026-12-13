import { Composition } from "remotion";
import { FPS, SIZES, totalFrames, type Ratio, type RenderProps } from "../../src/lib/gen/recipe";
import { Crea } from "./Crea";

export type CreaProps = RenderProps & { ratio?: Ratio };

const sample: CreaProps = {
  langue: "fr", date: "Samedi 13 décembre", heure: "06:00", musique: null, ratio: "9:16",
  plans: [
    { style: "centered_text", fond: { type: "couleur", couleur: "#3b3024" }, duree: 2.5, anim: "zoom_lent", textes: { texte: "POV : j'ai remarqué qu'une amie avait des mots de vocabulaire sur son écran de verrouillage" } },
    { style: "lockscreen", fond: { type: "couleur", couleur: "#24303b" }, duree: 3.5, anim: "zoom_lent", textes: { mot: "farouche", definition: "Qui fuit le contact des autres, par timidité ou méfiance" } },
  ],
};

export function Root() {
  return (
    <Composition
      id="Crea"
      component={Crea}
      fps={FPS}
      width={1080}
      height={1920}
      durationInFrames={totalFrames(sample)}
      defaultProps={sample}
      calculateMetadata={({ props }) => ({ durationInFrames: totalFrames(props), ...SIZES[props.ratio ?? "9:16"] })}
    />
  );
}
