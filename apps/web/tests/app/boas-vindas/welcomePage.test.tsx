import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

import BoasVindasRoute from "app/boas-vindas/page";
import { I18nProvider } from "components/18nProvider/I18nProvider";

import { type FakeResponse, mockApi, sessionOf, signedOut } from "@/tests/support/api";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: mockReplace }) }));

const unconfirmed = sessionOf({ username: "gustavopereira", email: "gustavo.pereira@gmail.com", confirmed: false });

const renderWelcome = async (patch?: FakeResponse) => {
  const fetchMock = mockApi({
    "GET /api/v1/user": unconfirmed,
    ...(patch ? { "PATCH /api/v1/user": patch } : {}),
    "DELETE /api/v1/session/logout": { status: 204 },
  });
  render(
    <I18nProvider>
      <BoasVindasRoute />
    </I18nProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: "Boas-vindas ao Buzzy." });
  return fetchMock;
};

const field = () => screen.getByLabelText("Nome de usuário");
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

describe("Boas-vindas (username confirmation)", () => {
  beforeEach(() => mockReplace.mockReset());

  it("prefills the generated username and previews the Início greeting", async () => {
    await renderWelcome();
    expect(field()).toHaveValue("gustavopereira");
    expect(screen.getByText("Olá, gustavopereira")).toBeInTheDocument();
    expect(screen.getByText("Entrou como gustavo.pereira@gmail.com.")).toBeInTheDocument();
  });

  it("keeps the generated username and opens Início", async () => {
    const fetchMock = await renderWelcome({ status: 200, body: {} });
    submit();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/inicio"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/user",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ username: "gustavopereira" }) }),
    );
  });

  it("sends a trimmed new username", async () => {
    const fetchMock = await renderWelcome({ status: 200, body: {} });
    fireEvent.change(field(), { target: { value: "  gus  " } });
    submit();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/inicio"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/user",
      expect.objectContaining({ body: JSON.stringify({ username: "gus" }) }),
    );
  });

  it("stops an empty username in the browser", async () => {
    const fetchMock = await renderWelcome();
    fireEvent.change(field(), { target: { value: "   " } });
    submit();
    expect(screen.getByText("Digite um nome de usuário")).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops a username over 30 characters in the browser", async () => {
    const fetchMock = await renderWelcome();
    fireEvent.change(field(), { target: { value: "a".repeat(31) } });
    expect(screen.getByText("31/30")).toBeInTheDocument();
    submit();
    expect(screen.getByText("Use até 30 caracteres")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says when the username is taken and stays", async () => {
    await renderWelcome({ status: 422, body: {} });
    fireEvent.change(field(), { target: { value: "ana" } });
    submit();
    expect(await screen.findByText("Esse nome já está em uso. Escolha outro.")).toBeInTheDocument();
    expect(field()).toHaveFocus();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("opens Início without a message when another tab already confirmed", async () => {
    await renderWelcome({ status: 409, body: {} });
    submit();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/inicio"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends an expired session to the login page", async () => {
    await renderWelcome({ status: 401 });
    submit();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
  });

  it("shows a generic message on an unexpected error and lets the person retry", async () => {
    await renderWelcome(new Error("offline"));
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível salvar agora.");
    expect(screen.getByRole("button", { name: "Continuar" })).toBeEnabled();
  });

  it("signs out when it is the wrong account", async () => {
    const fetchMock = await renderWelcome();
    fireEvent.click(screen.getByRole("button", { name: "Não é você? Sair" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/session/logout", expect.objectContaining({ method: "DELETE" }));
  });

  it("is only for unconfirmed usernames", async () => {
    mockApi({ "GET /api/v1/user": sessionOf({ username: "ana", email: "ana@buzzy.com", confirmed: true }) });
    render(
      <I18nProvider>
        <BoasVindasRoute />
      </I18nProvider>,
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/inicio"));
  });

  it("sends a signed-out visitor to the login page", async () => {
    mockApi({ "GET /api/v1/user": signedOut });
    render(
      <I18nProvider>
        <BoasVindasRoute />
      </I18nProvider>,
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
  });
});
