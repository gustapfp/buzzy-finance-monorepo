import type { Metadata } from "next";

import { DashboardPage } from "../../components/dashboard/DashboardPage";
import { SessionGate } from "../../components/shared/SessionGate/SessionGate";

export const metadata: Metadata = {
  title: "Início · Buzzy Finance",
};

const Inicio = () => {
  return (
    <SessionGate access="member" tone="light">
      <DashboardPage />
    </SessionGate>
  );
};

export default Inicio;
