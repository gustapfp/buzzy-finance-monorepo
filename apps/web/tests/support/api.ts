/** A fake `fetch` that answers by method and path, so a page's session check and its own calls can differ. */
export type FakeResponse = { status: number; body?: unknown } | Error;

export const mockApi = (routes: Record<string, FakeResponse | FakeResponse[]>) => {
  const queues = new Map(
    Object.entries(routes).map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value]]),
  );
  const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const queue = queues.get(key);
    if (!queue) throw new Error(`Unexpected request: ${key}`);
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!;
    if (answer instanceof Error) throw answer;
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

export const signedOut: FakeResponse = { status: 401 };

export const sessionOf = (user: { username: string; email: string; confirmed: boolean }): FakeResponse => ({
  status: 200,
  body: {
    session: { updated_at: "2026-12-17T10:00:00.000Z", expires_at: "2027-01-16T10:00:00.000Z" },
    user: {
      username: user.username,
      email: user.email,
      permission: ["create:session:own"],
      username_confirmed_at: user.confirmed ? "2026-12-17T10:00:00.000Z" : null,
    },
  },
});
