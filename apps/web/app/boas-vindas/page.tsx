import type { Metadata } from "next";

import { SessionGate } from "../../components/shared/SessionGate/SessionGate";
import { WelcomePage } from "../../components/welcome/WelcomePage";

export const metadata: Metadata = {
  title: "Boas-vindas · Buzzy Finance",
};

const BoasVindas = () => {
  return (
    <SessionGate access="welcome" tone="navy">
      <WelcomePage />
    </SessionGate>
  );
};

export default BoasVindas;
