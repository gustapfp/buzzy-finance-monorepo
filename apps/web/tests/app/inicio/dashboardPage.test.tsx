import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

import InicioRoute from "app/inicio/page";
import { I18nProvider } from "components/18nProvider/I18nProvider";

import { mockApi, sessionOf, signedOut } from "@/tests/support/api";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: mockReplace }) }));

const renderDashboard = () =>
  render(
    <I18nProvider>
      <InicioRoute />
    </I18nProvider>,
  );

const ana = sessionOf({ username: "ana", email: "ana@buzzy.com", confirmed: true });

describe("Início (dashboard)", () => {
  beforeEach(() => mockReplace.mockReset());

  it("greets the signed-in person and shows the coming-soon state", async () => {
    const fetchMock = mockApi({ "GET /api/v1/user": ana });
    renderDashboard();
    expect(await screen.findByRole("heading", { level: 1, name: "Olá, ana" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seu painel está quase pronto" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Buzzy, o axolote, acenando" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends a person without a session to the login page", async () => {
    mockApi({ "GET /api/v1/user": signedOut });
    renderDashboard();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
  });

  it("sends an unconfirmed username to Boas-vindas before showing anything", async () => {
    mockApi({ "GET /api/v1/user": sessionOf({ username: "ana", email: "ana@gmail.com", confirmed: false }) });
    renderDashboard();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/boas-vindas"));
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("offers to try again when the session check fails", async () => {
    const fetchMock = mockApi({ "GET /api/v1/user": [new Error("offline"), ana] });
    renderDashboard();
    fireEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Olá, ana" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("signs out and goes back to the login page", async () => {
    const fetchMock = mockApi({ "GET /api/v1/user": ana, "DELETE /api/v1/session/logout": { status: 204 } });
    renderDashboard();
    await screen.findByRole("heading", { level: 1, name: "Olá, ana" });
    const [signOut] = screen.getAllByRole("button", { name: "Sair" });
    fireEvent.click(signOut!);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/session/logout", expect.objectContaining({ method: "DELETE" }));
  });
});
