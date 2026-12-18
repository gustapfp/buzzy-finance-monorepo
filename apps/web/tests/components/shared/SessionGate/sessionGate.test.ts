import { decide, type SessionCheck } from "components/shared/SessionGate/routes";

const user = (confirmed: boolean): SessionCheck => ({
  kind: "signedIn",
  user: {
    username: "ana",
    email: "ana@buzzy.com",
    permission: [],
    username_confirmed_at: confirmed ? "2026-12-17" : null,
  },
});

// Where the gate sends each visitor, row by row.
describe("session gate decision", () => {
  it.each([
    ["public", { kind: "signedOut" }, { kind: "show" }],
    ["public", { kind: "failed" }, { kind: "show" }],
    ["public", user(false), { kind: "redirect", to: "/boas-vindas" }],
    ["public", user(true), { kind: "redirect", to: "/inicio" }],
    ["member", { kind: "signedOut" }, { kind: "redirect", to: "/login" }],
    ["member", { kind: "failed" }, { kind: "retry" }],
    ["member", user(false), { kind: "redirect", to: "/boas-vindas" }],
    ["member", user(true), { kind: "show" }],
    ["welcome", { kind: "signedOut" }, { kind: "redirect", to: "/login" }],
    ["welcome", { kind: "failed" }, { kind: "retry" }],
    ["welcome", user(false), { kind: "show" }],
    ["welcome", user(true), { kind: "redirect", to: "/inicio" }],
  ] as const)("%s page, %o → %o", (access, check, expected) => {
    expect(decide(access, check as SessionCheck)).toEqual(expected);
  });
});
