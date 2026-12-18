import { LandingPage } from "../components/landing/LandingPage";
import { SessionGate } from "../components/shared/SessionGate/SessionGate";

const HomePage = () => {
  return (
    <SessionGate access="public" tone="navy">
      <LandingPage />
    </SessionGate>
  );
};

export default HomePage;
