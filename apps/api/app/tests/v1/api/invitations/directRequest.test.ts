import { isDirectRequest } from "api/v1/invitations/helpers";

describe("isDirectRequest decides from the TCP peer and the headers (criterion 8)", () => {
  test.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])(
    "peer %s with no forwarding header is direct",
    (remoteAddress) => {
      expect(
        isDirectRequest({ remoteAddress, headers: { host: "localhost:8080", "content-type": "application/json" } }),
      ).toBe(true);
    },
  );

  test.each(["172.18.0.5", "::ffff:172.18.0.5", "192.168.0.10", undefined])(
    "peer %s is not direct",
    (remoteAddress) => {
      expect(isDirectRequest({ remoteAddress, headers: {} })).toBe(false);
    },
  );

  test.each(["forwarded", "via", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "X-Forwarded-Anything"])(
    "a loopback peer with the header %s is not direct",
    (name) => {
      expect(isDirectRequest({ remoteAddress: "127.0.0.1", headers: { [name]: "value" } })).toBe(false);
    },
  );

  test("a loopback peer with a header that only looks alike is still direct", () => {
    expect(isDirectRequest({ remoteAddress: "::1", headers: { "x-forwarded": "1", forwardedx: "1", vias: "1" } })).toBe(
      true,
    );
  });
});
