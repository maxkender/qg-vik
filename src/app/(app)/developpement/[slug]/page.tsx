import { Suspense } from "react";
import { DevAppView } from "@/components/dev/dev-app-view";

export default function DevAppPage() {
  return (
    <Suspense fallback={null}>
      <DevAppView />
    </Suspense>
  );
}
