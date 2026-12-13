import { AbsoluteFill, Img, interpolate, useCurrentFrame } from "remotion";
import type { Anim, Fond } from "../../../src/lib/gen/recipe";

/** Le fond d'un plan, recadré pour remplir l'image (9:16, 1:1 ou 4:5), avec un zoom lent ou un fondu. */
export function Background({ fond, anim, frames }: { fond: Fond; anim: Anim; frames: number }) {
  const frame = useCurrentFrame();
  const scale = anim === "zoom_lent" ? interpolate(frame, [0, frames], [1.02, 1.12], { extrapolateRight: "clamp" }) : 1;
  const opacity = anim === "fondu" ? interpolate(frame, [0, 10], [0, 1], { extrapolateRight: "clamp" }) : 1;
  if (fond.type === "couleur") return <AbsoluteFill style={{ backgroundColor: fond.couleur }} />;
  return (
    <AbsoluteFill style={{ overflow: "hidden", opacity }}>
      {fond.type === "image" && <Img src={fond.url} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${scale})` }} />}
    </AbsoluteFill>
  );
}
