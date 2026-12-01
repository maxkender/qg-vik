import { Suspense } from "react";
import { DashboardSwitch } from "@/components/dashboard/dashboard-switch";

// Dashboard : la rentabilité par app et par pays, et la trésorerie.
export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <DashboardSwitch />
    </Suspense>
  );
}
