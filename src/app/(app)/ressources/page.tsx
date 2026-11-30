import { Suspense } from "react";
import { LibraryView } from "@/components/library/library-view";

// Ressources : liens et guides, fichiers à télécharger, légal et accès, sur une seule page.
export default function LibraryPage() {
  return (
    <Suspense fallback={null}>
      <LibraryView />
    </Suspense>
  );
}
