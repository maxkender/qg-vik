"use client";

import { useDashTab } from "@/components/dashboard/dash-tabs";
import { FinanceView } from "@/components/dashboard/finance-view";
import TreasuryView from "@/components/dashboard/treasury-view";

export function DashboardSwitch() {
  return useDashTab() === "tresorerie" ? <TreasuryView /> : <FinanceView />;
}
