import { mailManager } from "infra/email/mailManager";
import { waitForServices } from "infra/scripts/waitForServices";
import { deleteAllEmails, getLastEmail } from "../utils";

beforeAll(async () => {
  await waitForServices();
});

describe("infra/email/mailManager", () => {
  test("sendEmail()", async () => {
    await deleteAllEmails();

    await mailManager.sendEmail({
      from: "guga <guga@buzzy.com.br>",
      to: "guga@guga.dev",
      subject: "Teste de assunto",
      text: "Teste de corpo.",
    });

    await mailManager.sendEmail({
      from: "guga <guga@buzzy.com.br>",
      to: "guga@guga.dev",
      subject: "Último email enviado",
      text: "Corpo do último email.",
    });

    const lastEmail = await getLastEmail();
    expect(lastEmail.sender).toBe("<guga@buzzy.com.br>");
    expect(lastEmail.recipients[0]).toBe("<guga@guga.dev>");
    expect(lastEmail.subject).toBe("Último email enviado");
    expect(lastEmail.text).toBe("Corpo do último email.\r\n");
  });

  test("sendEmail() with SMTP unreachable rejects with 503 and leaves no unhandled rejection", async () => {
    const unhandled: unknown[] = [];
    const recordUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", recordUnhandled);
    const smtpPort = process.env.SMTP_PORT;
    process.env.SMTP_PORT = "1";

    try {
      await jest.isolateModulesAsync(async () => {
        const { mailManager: unreachableMailManager } =
          jest.requireActual<typeof import("infra/email/mailManager")>("infra/email/mailManager");

        await expect(
          unreachableMailManager.sendEmail({
            from: "guga <guga@buzzy.com.br>",
            to: "guga@guga.dev",
            subject: "Sem servidor",
            text: "Não deve chegar.",
          }),
        ).rejects.toMatchObject({ name: "service_unavailable_error", status_code: 503 });
      });
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(unhandled).toEqual([]);
    } finally {
      process.env.SMTP_PORT = smtpPort;
      process.off("unhandledRejection", recordUnhandled);
    }
  });
});
