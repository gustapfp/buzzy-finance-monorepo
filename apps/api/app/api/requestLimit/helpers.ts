import type { ConnectionPeer } from "../v1/invitations/types";
import { REQUESTS_PER_WINDOW, WINDOW_MS } from "./consts";
import type { RequestWindow } from "./types";

// Caddy replaces whatever X-Forwarded-For the client sent with the address of the connection. A proxy that appends
// instead would put it last, so the last address is never the client's choice.
export const clientAddress = ({ remoteAddress, headers }: ConnectionPeer): string => {
  const forwardedFor = String(headers["x-forwarded-for"] ?? "");
  return forwardedFor.split(",").at(-1)?.trim() || String(remoteAddress);
};

export const createRequestCounter = (now: () => number = () => performance.now()) => {
  const windows = new Map<string, RequestWindow>();

  // Every window lasts the same and a Map keeps insertion order, so the ended ones are always at the front.
  const dropEndedWindows = (time: number) => {
    for (const [address, { endsAt }] of windows) {
      if (endsAt > time) {
        return;
      }
      windows.delete(address);
    }
  };

  return {
    // Counts one request; 0 means it may go on.
    secondsToWait: (address: string): number => {
      const time = now();
      dropEndedWindows(time);
      const window = windows.get(address) ?? { requests: 0, endsAt: time + WINDOW_MS };
      window.requests += 1;
      windows.set(address, window);
      return window.requests > REQUESTS_PER_WINDOW ? Math.ceil((window.endsAt - time) / 1000) : 0;
    },
    size: () => windows.size,
  };
};
