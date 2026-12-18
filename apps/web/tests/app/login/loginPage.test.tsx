import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

import LoginRoute from "app/login/page";
import { I18nProvider } from "components/18nProvider/I18nProvider";

import { type FakeResponse, mockApi, sessionOf, signedOut } from "@/tests/support/api";

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockSearch = "";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

const renderLogin = async (login?: FakeResponse) => {
  const fetchMock = mockApi({
    "GET /api/v1/user": signedOut,
    ...(login ? { "POST /api/v1/session/login": login } : {}),
  });
  render(
    <I18nProvider>
      <LoginRoute />
    </I18nProvider>,
  );
  await screen.findByLabelText("E-mail");
  return fetchMock;
};

const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: password } });
};

describe("Login page", () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockReplace.mockReset();
    mockSearch = "";
  });

  it("asks for both fields before calling the API", async () => {
    const fetchMock = await renderLogin();
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(screen.getByText("Digite seu e-mail")).toBeInTheDocument();
    expect(screen.getByText("Digite sua senha")).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Senha")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears only the field being typed in, until the next submit", async () => {
    await renderLogin();
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "a" } });
    expect(screen.queryByText("Digite seu e-mail")).not.toBeInTheDocument();
    expect(screen.queryByText("Digite um e-mail no formato nome@exemplo.com")).not.toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByText("Digite sua senha")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(screen.getByText("Digite um e-mail no formato nome@exemplo.com")).toBeInTheDocument();
  });

  it("rejects an e-mail without a domain", async () => {
    const fetchMock = await renderLogin();
    fill("ana", "secret");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(screen.getByText("Digite um e-mail no formato nome@exemplo.com")).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Senha")).toHaveAttribute("aria-invalid", "false");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("locks the form while signing in, Google button included", async () => {
    await renderLogin();
    global.fetch = jest.fn(() => new Promise<Response>(() => {}));
    fill("ana@buzzy.com", "secret");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("button", { name: "Entrando…" })).toBeDisabled();
    expect(screen.getByLabelText("E-mail")).toBeDisabled();
    expect(screen.getByLabelText("Senha")).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Entrar com Google" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar com Google" })).toBeDisabled();
  });

  it("posts the credentials and opens Início on success", async () => {
    const fetchMock = await renderLogin({ status: 200 });
    fill(" ana@buzzy.com ", "secret");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/inicio"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/session/login",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "ana@buzzy.com", password: "secret" }) }),
    );
  });

  it("explains a 401 without leaving the page, and no longer mentions confirming the email", async () => {
    await renderLogin({ status: 401 });
    fill("ana@buzzy.com", "wrong");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("E-mail ou senha incorretos.");
    expect(alert).not.toHaveTextContent("confirme seu e-mail");
    // Decided on the canvas (version B): only the alert on top, no field turns red.
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByLabelText("Senha")).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByLabelText("E-mail")).toHaveValue("ana@buzzy.com");
    expect(screen.getByLabelText("E-mail")).toBeEnabled();
    expect(screen.getByRole("link", { name: "Entrar com Google" })).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows a generic message when the API is down", async () => {
    await renderLogin(new Error("offline"));
    fill("ana@buzzy.com", "secret");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível entrar agora. Tente de novo em alguns minutos.",
    );
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
  });

  it("shows and hides the password", async () => {
    await renderLogin();
    const password = screen.getByLabelText("Senha");
    expect(password).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(password).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Ocultar senha" }));
    expect(password).toHaveAttribute("type", "password");
  });

  it("starts Google sign-in as a whole-page navigation to the API", async () => {
    await renderLogin();
    const google = screen.getByRole("link", { name: "Entrar com Google" });
    expect(google).toHaveAttribute("href", "/api/v1/session/login/google");
    expect(google).toHaveAttribute("data-variant", "outline");
  });

  it.each([
    ["access_denied", "Você cancelou a entrada com o Google."],
    ["email_not_verified", "Sua conta Google não tem um e-mail verificado."],
    ["account_conflict", "Este e-mail já está ligado a outra conta Google."],
    ["not_invited", "Este e-mail ainda não foi convidado para o Buzzy."],
    ["try_again", "Não deu para entrar com o Google. Tente de novo."],
    ["something_new", "Não deu para entrar com o Google. Tente de novo."],
  ])("shows the Google refusal %s", async (code, message) => {
    mockSearch = `error=${code}`;
    await renderLogin();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("E-mail")).toHaveValue("");
    expect(screen.getByLabelText("Senha")).toHaveValue("");
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "false");
  });

  it("sends a person who is already signed in to Início", async () => {
    mockApi({ "GET /api/v1/user": sessionOf({ username: "ana", email: "ana@buzzy.com", confirmed: true }) });
    render(
      <I18nProvider>
        <LoginRoute />
      </I18nProvider>,
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/inicio"));
  });
});
