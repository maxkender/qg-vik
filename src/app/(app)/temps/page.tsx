import { Suspense } from "react";
import { TimesheetView } from "@/components/timesheet/timesheet-view";

// Productivité : la semaine par créneaux de 30 minutes (prévu, fait, catégorie), son bilan et ses catégories.
export default function TimesheetPage() {
  return (
    <Suspense fallback={null}>
      <TimesheetView />
    </Suspense>
  );
}
