import { Suspense } from "react";
import { PubsView } from "@/components/pubs/pubs-view";

// Pubs : les campagnes Meta de chaque app, leur rentabilité, les créas et le journal des tests. Lecture seule chez Meta.
export default function PubsPage() {
  return (
    <Suspense fallback={null}>
      <PubsView />
    </Suspense>
  );
}
