import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginPage } from "../../components/login/LoginPage";
import { SessionGate } from "../../components/shared/SessionGate/SessionGate";

export const metadata: Metadata = {
  title: "Entrar · Buzzy Finance",
};

// LoginPage reads `?error=` from the URL, which Next only allows inside a Suspense boundary.
const Login = () => {
  return (
    <SessionGate access="public" tone="navy">
      <Suspense>
        <LoginPage />
      </Suspense>
    </SessionGate>
  );
};

export default Login;
