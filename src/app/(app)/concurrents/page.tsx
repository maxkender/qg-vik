import { Suspense } from "react";
import { CompetitorsView } from "@/components/competitors/competitors-view";

// Concurrents : chiffres App Store et marketing trouvés par l'agent de recherche.
export default function CompetitorsPage() {
  return (
    <Suspense fallback={null}>
      <CompetitorsView />
    </Suspense>
  );
}
