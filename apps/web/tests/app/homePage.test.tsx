import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

import HomePage from "app/page";
import { I18nProvider } from "components/18nProvider/I18nProvider";

import { mockApi, sessionOf, signedOut } from "@/tests/support/api";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: mockReplace, push: jest.fn() }) }));

const renderHome = () =>
  render(
    <I18nProvider>
      <HomePage />
    </I18nProvider>,
  );

describe("Home page", () => {
  beforeEach(() => mockReplace.mockReset());

  it("shows the headline, the sign-in action and the mascot to a signed-out visitor", async () => {
    mockApi({ "GET /api/v1/user": signedOut });
    renderHome();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Seu dinheiro em ordem, sem planilha." }),
    ).toBeInTheDocument();
    const signIn = screen.getAllByRole("link", { name: "Entrar" });
    expect(signIn.length).toBeGreaterThan(0);
    signIn.forEach((link) => expect(link).toHaveAttribute("href", "/login"));
    expect(screen.getByRole("img", { name: "Buzzy, o axolote, acenando atrás do cartão" })).toBeInTheDocument();
  });

  it("sends a signed-in person, or a Google sign-in landing here, on to Início", async () => {
    mockApi({ "GET /api/v1/user": sessionOf({ username: "ana", email: "ana@buzzy.com", confirmed: true }) });
    renderHome();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/inicio"));
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("sends a first Google sign-in to confirm the username", async () => {
    mockApi({ "GET /api/v1/user": sessionOf({ username: "ana", email: "ana@gmail.com", confirmed: false }) });
    renderHome();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/boas-vindas"));
  });

  it("still shows the landing when the session check fails", async () => {
    mockApi({ "GET /api/v1/user": new Error("offline") });
    renderHome();
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
