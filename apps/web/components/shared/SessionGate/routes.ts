/** The routes the session gate knows about (web-screens.md D1). */
export const ROUTES = {
  landing: "/",
  login: "/login",
  home: "/inicio",
  welcome: "/boas-vindas",
} as const;

export type SessionUser = {
  username: string;
  email: string;
  permission: string[];
  /** Null until the person keeps or changes the username Google sign-in generated. */
  username_confirmed_at: string | null;
};

/**
 * Who a page is for:
 * - `public`: the landing and the login. Signed-out people see it; anyone signed in moves on.
 * - `member`: Início and every signed-in page. Needs a session and a confirmed username.
 * - `welcome`: the username confirmation. Needs a session whose username is not confirmed yet.
 */
export type Access = "public" | "member" | "welcome";

/** What `GET /api/v1/user` told us. `failed` is a network error or any answer other than 200 or 401. */
export type SessionCheck = { kind: "signedOut" } | { kind: "signedIn"; user: SessionUser } | { kind: "failed" };

export type GateDecision = { kind: "show" } | { kind: "redirect"; to: string } | { kind: "retry" };

/** The table of web-screens.md D1, as one pure function so every page follows it the same way. */
export const decide = (access: Access, check: SessionCheck): GateDecision => {
  if (check.kind === "failed") {
    return access === "public" ? { kind: "show" } : { kind: "retry" };
  }
  if (check.kind === "signedOut") {
    return access === "public" ? { kind: "show" } : { kind: "redirect", to: ROUTES.login };
  }
  const confirmed = check.user.username_confirmed_at !== null;
  if (!confirmed) {
    return access === "welcome" ? { kind: "show" } : { kind: "redirect", to: ROUTES.welcome };
  }
  return access === "member" ? { kind: "show" } : { kind: "redirect", to: ROUTES.home };
};
