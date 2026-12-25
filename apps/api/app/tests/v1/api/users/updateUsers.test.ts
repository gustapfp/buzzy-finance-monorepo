import { DB, DB_POOL } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  createUser,
  updateUser,
  applyMigrations,
  cleanDatabase,
  loginUser,
  extractSessionCookie,
  registerAndActivate,
  getCurrentUser,
  deleteAllEmails,
  listEmails,
  ISO_TIMESTAMP,
  UNAUTHORIZED_BODY,
  FORBIDDEN_BODY,
  EMAIL_REFUSED_BODY,
} from "../utils";
import { Permission, PERMISSIONS } from "infra/auth/authorization";
import userModel from "api/v1/users/model";
import { NotFoundError } from "infra/errors/NotFoundError";
import { PermissionError } from "infra/errors/PermissionError";

describe("PUT /v1/user/:username", () => {
  let client: any;
  let cookie: string;

  const seedUser = {
    username: "user1",
    email: "user1@gmail.com",
    password: "user1234",
  };

  const otherUser = {
    username: "user2",
    email: "user2@gmail.com",
    password: "user2234",
  };

  beforeAll(async () => {
    await waitForServices();
  });

  describe("Successful response", () => {
    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
      } finally {
        client.release();
      }
      await registerAndActivate(seedUser);
      const loginResponse = await loginUser({ email: seedUser.email, password: seedUser.password });
      cookie = extractSessionCookie(loginResponse);
    });

    it("Updates the username and returns a 200 response", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "newUsername",
        },
        cookie,
      );
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toEqual({
        username: "newUsername",
        email: seedUser.email,
        updated_at: expect.any(String),
      });
    });

    it("Refuses a new email with a 422 response and keeps the stored one", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          email: "newemail@gmail.com",
        },
        cookie,
      );
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
      const stored = await DB.query(`SELECT email FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
        seedUser.username,
      ]);
      expect(stored.rows[0].email).toBe(seedUser.email);
    });

    it("Updates the password and returns a 200 response", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          password: "newPassword123",
        },
        cookie,
      );
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toEqual({
        username: seedUser.username,
        email: seedUser.email,
        updated_at: expect.any(String),
      });
      expect(body).not.toHaveProperty("password");
    });

    it("Ignores a permission field in the payload and does not change stored permissions", async () => {
      const before = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
        seedUser.username,
      ]);
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          permission: "create:invoice:own",
        },
        cookie,
      );
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toEqual({
        username: seedUser.username,
        email: seedUser.email,
        updated_at: expect.any(String),
      });

      const result = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
        seedUser.username,
      ]);
      expect(result.rows[0].permission).toEqual(before.rows[0].permission);
    });

    it("Updates multiple fields at once", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "updatedUser",
          password: "newPassword123",
        },
        cookie,
      );
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toEqual({
        username: "updatedUser",
        email: seedUser.email,
        updated_at: expect.any(String),
      });
      const newLogin = await loginUser({ email: seedUser.email, password: "newPassword123" });
      expect(newLogin.status).toBe(200);
    });

    it("Does not return sensitive fields in the response", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "safeUser",
        },
        cookie,
      );
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).not.toHaveProperty("password");
      expect(body).not.toHaveProperty("id");
    });

    it("Updates updated_at timestamp", async () => {
      const beforeUpdate = await DB.query(`SELECT updated_at FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
        seedUser.username,
      ]);
      const originalTimestamp = beforeUpdate.rows[0].updated_at;

      await new Promise((resolve) => setTimeout(resolve, 50));

      await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "timestampUser",
        },
        cookie,
      );

      const afterUpdate = await DB.query(`SELECT updated_at FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
        "timestampUser",
      ]);
      const newTimestamp = afterUpdate.rows[0].updated_at;

      expect(new Date(newTimestamp).getTime()).toBeGreaterThan(new Date(originalTimestamp).getTime());
    });
  });

  describe("Validation errors", () => {
    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
      } finally {
        client.release();
      }
      await registerAndActivate(seedUser);
      await createUser({
        username: "user2",
        email: "user2@gmail.com",
        password: "user2234",
      });
      const loginResponse = await loginUser({ email: seedUser.email, password: seedUser.password });
      cookie = extractSessionCookie(loginResponse);
    });

    it("Throws an error when updating to an existing username", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "user2",
        },
        cookie,
      );
      expect(response.status).toBe(422);
    });

    it("Refuses another user's email with the same 422 body as any email", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          email: "user2@gmail.com",
        },
        cookie,
      );
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
    });

    const validationErrorBody = (field: string) => ({
      name: "validation_error",
      message: `These fields are not valid: ${field}`,
      action: "Fix the provided fields and try again.",
      status_code: 422,
    });

    it("C2 a taken username is refused naming username", async () => {
      const response = await updateUser(seedUser.username, { username: "user2" }, cookie);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(validationErrorBody("username"));
    });

    it("A request with no JSON body is refused naming body, not with a 500", async () => {
      const response = await fetch(`${process.env.BASE_URL}/api/v1/user/${seedUser.username}`, {
        method: "PUT",
        headers: { "Content-Type": "text/plain", "User-Agent": "jest-test-agent", Cookie: cookie },
        body: "email=attacker@gmail.com",
      });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(validationErrorBody("body"));
    });

    it.each([
      ["7", "a".repeat(7)],
      ["129", "a".repeat(129)],
    ])("C2 a password of %s characters is refused naming password", async (_length, password) => {
      const response = await updateUser(seedUser.username, { password }, cookie);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(validationErrorBody("password"));
      const oldLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      expect(oldLogin.status).toBe(200);
    });

    it.each([
      ["8", "b".repeat(8)],
      ["128", "b".repeat(128)],
    ])("C2 a password of %s characters is accepted", async (_length, password) => {
      const response = await updateUser(seedUser.username, { password }, cookie);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        username: seedUser.username,
        email: seedUser.email,
        updated_at: expect.stringMatching(ISO_TIMESTAMP),
      });
      expect((await loginUser({ email: seedUser.email, password })).status).toBe(200);
    });

    it("Username uniqueness check is case-insensitive", async () => {
      const response = await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "User2",
        },
        cookie,
      );
      expect(response.status).toBe(422);
    });
  });

  describe("Validates Authentication", () => {
    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
      } finally {
        client.release();
      }
      await registerAndActivate(seedUser);
      const loginResponse = await loginUser({ email: seedUser.email, password: seedUser.password });
      cookie = extractSessionCookie(loginResponse);
    });

    it("New password must be encrypted", async () => {
      const newPassword = "newSecurePassword";
      await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          password: newPassword,
        },
        cookie,
      );

      const result = await DB.query(
        `SELECT account.password FROM account JOIN users ON users.id = account.user_id WHERE LOWER(users.username) = LOWER($1) LIMIT 1;`,
        [seedUser.username],
      );
      const storedHash = result.rows[0].password;

      expect(storedHash).not.toBe(newPassword);
      expect(storedHash).not.toBe(`${newPassword}.${process.env.APP_SECRET}`);
      expect(storedHash).not.toContain(newPassword);
    });

    it("Password is not re-hashed when not provided in update", async () => {
      const beforeUpdate = await DB.query(
        `SELECT account.password FROM account JOIN users ON users.id = account.user_id WHERE LOWER(users.username) = LOWER($1) LIMIT 1;`,
        [seedUser.username],
      );
      const originalHash = beforeUpdate.rows[0].password;

      await updateUser(
        seedUser.username,
        {
          current_username: seedUser.username,
          username: "renamedUser",
        },
        cookie,
      );

      const afterUpdate = await DB.query(
        `SELECT account.password FROM account JOIN users ON users.id = account.user_id WHERE LOWER(users.username) = LOWER($1) LIMIT 1;`,
        ["renamedUser"],
      );
      const updatedHash = afterUpdate.rows[0].password;

      expect(updatedHash).toBe(originalHash);
    });
  });

  describe("Session and ownership", () => {
    const storedAccount = async (username: string) => {
      const result = await DB.query(
        `SELECT users.username, users.email, users.updated_at, account.password FROM users JOIN account ON account.user_id = users.id WHERE LOWER(users.username) = LOWER($1) AND account.provider_id = 'credential' LIMIT 1;`,
        [username],
      );
      return result.rows[0];
    };

    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
        await deleteAllEmails();
      } finally {
        client.release();
      }
      await registerAndActivate(seedUser);
      await registerAndActivate(otherUser);
    });

    it("Without a session returns 401 and changes nothing", async () => {
      const before = await storedAccount(seedUser.username);

      const response = await updateUser(seedUser.username, {
        username: "hijacked",
        email: "attacker@gmail.com",
        password: "attackerPassword",
      });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
      expect(await storedAccount(seedUser.username)).toEqual(before);
      const oldLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      expect(oldLogin.status).toBe(200);
    });

    it("With an invalid session cookie returns 401 and changes nothing", async () => {
      const before = await storedAccount(seedUser.username);

      const response = await updateUser(
        seedUser.username,
        { password: "attackerPassword" },
        "better-auth.session_token=not-a-real-token",
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
      expect(await storedAccount(seedUser.username)).toEqual(before);
    });

    it("Without a session returns 401 before checking whether an email is taken", async () => {
      const response = await updateUser(seedUser.username, { email: otherUser.email });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
    });

    it("With another user's session returns 403 and changes nothing", async () => {
      const before = await storedAccount(seedUser.username);
      const otherLogin = await loginUser({ email: otherUser.email, password: otherUser.password });
      const otherCookie = extractSessionCookie(otherLogin);

      const response = await updateUser(
        seedUser.username,
        {
          username: "hijacked",
          email: "attacker@gmail.com",
          password: "attackerPassword",
        },
        otherCookie,
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(FORBIDDEN_BODY);
      expect(await storedAccount(seedUser.username)).toEqual(before);
      expect(await storedAccount(otherUser.username)).toMatchObject({
        username: otherUser.username,
        email: otherUser.email,
      });
      const oldLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      expect(oldLogin.status).toBe(200);
      expect((await getCurrentUser(otherCookie)).status).toBe(200);
    });

    it("C3 without a session returns 401 for a body with only an email", async () => {
      const before = await storedAccount(seedUser.username);

      const response = await updateUser(seedUser.username, { email: "attacker@gmail.com" });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
      expect(await storedAccount(seedUser.username)).toEqual(before);
    });

    it("C3 with another user's session returns 403 for a body with only an email", async () => {
      const before = await storedAccount(seedUser.username);
      const otherLogin = await loginUser({ email: otherUser.email, password: otherUser.password });

      const response = await updateUser(
        seedUser.username,
        { email: "attacker@gmail.com" },
        extractSessionCookie(otherLogin),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(FORBIDDEN_BODY);
      expect(await storedAccount(seedUser.username)).toEqual(before);
    });

    it("With a session and a username that does not exist returns 403", async () => {
      const login = await loginUser({ email: seedUser.email, password: seedUser.password });

      const response = await updateUser("nobody", { username: "renamed" }, extractSessionCookie(login));

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(FORBIDDEN_BODY);
      expect(await storedAccount(seedUser.username)).toMatchObject({ username: seedUser.username });
    });

    it("With the user's own session updates their own row", async () => {
      const login = await loginUser({ email: seedUser.email, password: seedUser.password });

      const response = await updateUser(seedUser.username, { username: "renamed" }, extractSessionCookie(login));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        username: "renamed",
        email: seedUser.email,
        updated_at: expect.stringMatching(ISO_TIMESTAMP),
      });
      expect(await storedAccount("renamed")).toMatchObject({ username: "renamed", email: seedUser.email });
      expect(await storedAccount(otherUser.username)).toMatchObject({
        username: otherUser.username,
        email: otherUser.email,
      });
    });

    it("With the user's own session accepts the username in a different case", async () => {
      const login = await loginUser({ email: seedUser.email, password: seedUser.password });

      const response = await updateUser("USER1", { username: "cased" }, extractSessionCookie(login));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        username: "cased",
        email: seedUser.email,
        updated_at: expect.stringMatching(ISO_TIMESTAMP),
      });
    });
  });

  describe("Error handling", () => {
    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
      } finally {
        client.release();
      }
    });

    it("Without a session and a username that does not exist returns 401", async () => {
      const response = await updateUser("nonExistentUser", {
        current_username: "nonExistentUser",
        username: "newName",
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toHaveProperty("name", "unauthorized");
    });
  });

  describe("userModel.addUserPermission / removeUserPermission", () => {
    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
      } finally {
        client.release();
      }
      await createUser(seedUser);
      await DB.query(`UPDATE users SET permission = $2 WHERE username = $1`, [
        seedUser.username,
        [PERMISSIONS.READ_OWN_TOKEN],
      ]);
    });

    describe("addUserPermission", () => {
      it("Adds a new permission and returns the updated user", async () => {
        const updatedUser = await userModel.addUserPermission(seedUser.username, PERMISSIONS.READ_OWN_SESSION);

        expect(updatedUser).not.toBeNull();
        expect(updatedUser!.permission).toEqual(
          expect.arrayContaining([PERMISSIONS.READ_OWN_TOKEN, PERMISSIONS.READ_OWN_SESSION]),
        );
        expect(updatedUser!.permission).toHaveLength(2);

        const result = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
          seedUser.username,
        ]);
        expect(result.rows[0].permission).toEqual(
          expect.arrayContaining([PERMISSIONS.READ_OWN_TOKEN, PERMISSIONS.READ_OWN_SESSION]),
        );
      });

      it("Returns null and leaves the array unchanged when the user already has the permission", async () => {
        const result = await userModel.addUserPermission(seedUser.username, PERMISSIONS.READ_OWN_TOKEN);
        expect(result).toBeNull();

        const dbResult = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
          seedUser.username,
        ]);
        expect(dbResult.rows[0].permission).toEqual([PERMISSIONS.READ_OWN_TOKEN]);
      });

      it("Throws NotFoundError when the user does not exist", async () => {
        await expect(userModel.addUserPermission("nonExistentUser", PERMISSIONS.READ_OWN_SESSION)).rejects.toThrow(
          NotFoundError,
        );
      });

      it("Throws PermissionError for a well-formed permission that isn't defined in the PERMISSIONS catalog", async () => {
        const undocumentedPermission: Permission = "delete:token:any";
        await expect(userModel.addUserPermission(seedUser.username, undocumentedPermission)).rejects.toThrow(
          PermissionError,
        );

        const dbResult = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
          seedUser.username,
        ]);
        expect(dbResult.rows[0].permission).toEqual([PERMISSIONS.READ_OWN_TOKEN]);
      });

      it("Throws PermissionError when a non-string value is passed", async () => {
        await expect(userModel.addUserPermission(seedUser.username, 12345 as unknown as Permission)).rejects.toThrow(
          PermissionError,
        );
      });

      it("Throws PermissionError when permission is undefined", async () => {
        await expect(
          userModel.addUserPermission(seedUser.username, undefined as unknown as Permission),
        ).rejects.toThrow(PermissionError);
      });
    });

    describe("removeUserPermission", () => {
      it("Removes an existing permission and returns the updated user", async () => {
        const updatedUser = await userModel.removeUserPermission(seedUser.username, PERMISSIONS.READ_OWN_TOKEN);

        expect(updatedUser).not.toBeNull();
        expect(updatedUser!.permission).toEqual([]);
      });

      it("Returns null and leaves the array unchanged when the user doesn't have the permission", async () => {
        const result = await userModel.removeUserPermission(seedUser.username, PERMISSIONS.READ_OWN_SESSION);
        expect(result).toBeNull();

        const dbResult = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
          seedUser.username,
        ]);
        expect(dbResult.rows[0].permission).toEqual([PERMISSIONS.READ_OWN_TOKEN]);
      });

      it("Throws NotFoundError when the user does not exist", async () => {
        await expect(userModel.removeUserPermission("nonExistentUser", PERMISSIONS.READ_OWN_TOKEN)).rejects.toThrow(
          NotFoundError,
        );
      });

      it("Throws PermissionError for a well-formed permission that isn't defined in the PERMISSIONS catalog", async () => {
        const undocumentedPermission: Permission = "delete:token:any";
        await expect(userModel.removeUserPermission(seedUser.username, undocumentedPermission)).rejects.toThrow(
          PermissionError,
        );
      });

      it("Removes every occurrence if the same permission was stored more than once", async () => {
        await DB.query(`UPDATE users SET permission = permission || $2 WHERE LOWER(username) = LOWER($1);`, [
          seedUser.username,
          [PERMISSIONS.READ_OWN_TOKEN],
        ]);
        const before = await DB.query(`SELECT permission FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [
          seedUser.username,
        ]);
        expect(before.rows[0].permission).toEqual([PERMISSIONS.READ_OWN_TOKEN, PERMISSIONS.READ_OWN_TOKEN]);

        const updatedUser = await userModel.removeUserPermission(seedUser.username, PERMISSIONS.READ_OWN_TOKEN);
        expect(updatedUser!.permission).toEqual([]);
      });
    });
  });

  describe("Criteria", () => {
    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
        await applyMigrations();
        await deleteAllEmails();
      } finally {
        client.release();
      }
    });

    it("C19 password change keeps the current session and drops the other", async () => {
      await registerAndActivate(seedUser);
      const firstLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      const secondLogin = await loginUser({ email: seedUser.email, password: seedUser.password }, "other-agent");
      const currentCookie = extractSessionCookie(firstLogin);
      const otherCookie = extractSessionCookie(secondLogin);
      const newPassword = "newPassword123";

      const response = await updateUser(seedUser.username, { password: newPassword }, currentCookie);
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toEqual({
        username: seedUser.username,
        email: seedUser.email,
        updated_at: expect.stringMatching(ISO_TIMESTAMP),
      });
      expect(body).not.toHaveProperty("password");

      const newLogin = await loginUser({ email: seedUser.email, password: newPassword });
      const newLoginBody = await newLogin.json();
      const sessionCookie = newLogin.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith("better-auth.session_token="));
      expect(newLogin.status).toBe(200);
      expect(newLoginBody).toEqual({});
      expect(newLoginBody).not.toHaveProperty("session_token");
      expect(newLoginBody).not.toHaveProperty("password");
      expect(sessionCookie).toContain("HttpOnly");
      expect(sessionCookie).toContain("Path=/");
      expect(sessionCookie).toContain("Max-Age=2592000");
      expect(sessionCookie).not.toMatch(/;\s*Secure(?:;|$)/);

      const oldLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      expect(oldLogin.status).toBe(401);
      expect(await oldLogin.json()).toEqual(UNAUTHORIZED_BODY);
      expect(oldLogin.headers.get("set-cookie")).toBeNull();

      const current = await getCurrentUser(currentCookie);
      expect(current.status).toBe(200);
      const other = await getCurrentUser(otherCookie, { "User-Agent": "other-agent" });
      expect(other.status).toBe(401);
      expect(await other.json()).toEqual(UNAUTHORIZED_BODY);
    });

    it("C20 username update sends no email and keeps sessions", async () => {
      await registerAndActivate(seedUser);
      await deleteAllEmails();
      const firstLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      const secondLogin = await loginUser({ email: seedUser.email, password: seedUser.password }, "other-agent");
      const response = await updateUser(seedUser.username, { username: "renamed" }, extractSessionCookie(firstLogin));
      const body = await response.json();
      const stored = await DB.query(`SELECT email FROM users WHERE username = $1`, ["renamed"]);
      expect(response.status).toBe(200);
      expect(body).toEqual({
        username: "renamed",
        email: stored.rows[0].email,
        updated_at: expect.stringMatching(ISO_TIMESTAMP),
      });
      expect(body).not.toHaveProperty("password");
      expect(await listEmails()).toHaveLength(0);
      expect((await getCurrentUser(extractSessionCookie(firstLogin))).status).toBe(200);
      expect((await getCurrentUser(extractSessionCookie(secondLogin), { "User-Agent": "other-agent" })).status).toBe(
        200,
      );
    });

    const storedState = async (email: string) => {
      const user = await DB.query(
        `SELECT id, username, email, email_verified, updated_at FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1;`,
        [email],
      );
      const userId = user.rows[0].id;
      const account = await DB.query(
        `SELECT password, updated_at FROM account WHERE user_id = $1 AND provider_id = 'credential';`,
        [userId],
      );
      const sessions = await DB.query(
        `SELECT token, user_agent, expires_at, updated_at FROM session WHERE user_id = $1 ORDER BY token;`,
        [userId],
      );
      // Every authenticated request slides its own session's expiry (session.updateAge is 0), so that row is
      // compared by token only; every other session row must stay exactly as it was.
      return {
        user: user.rows[0],
        account: account.rows,
        sessionTokens: sessions.rows.map((row) => row.token),
        sessionsNotUsedByTheRequest: sessions.rows.filter((row) => row.user_agent !== "jest-test-agent"),
      };
    };

    it.each([
      ["a new email", { email: "new@gmail.com" }],
      ["their current email", { email: seedUser.email }],
      ["their current email in another case", { email: "USER1@gmail.com" }],
      ["a null email", { email: null }],
      ["an empty email", { email: "" }],
      ["another user's email", { email: otherUser.email }],
    ])("C1 a body with %s is refused with 422 and changes nothing", async (_label, body) => {
      await registerAndActivate(seedUser);
      await registerAndActivate(otherUser);
      const firstLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      await loginUser({ email: seedUser.email, password: seedUser.password }, "other-agent");
      await deleteAllEmails();
      const before = await storedState(seedUser.email);
      const otherBefore = await storedState(otherUser.email);

      const response = await updateUser(seedUser.username, body, extractSessionCookie(firstLogin));

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
      expect(await storedState(seedUser.email)).toEqual(before);
      expect(await storedState(otherUser.email)).toEqual(otherBefore);
      expect(before.sessionTokens).toHaveLength(2);
      expect(before.sessionsNotUsedByTheRequest).toHaveLength(1);
      expect(await listEmails()).toHaveLength(0);
    });

    it("C1 a body with username, password and email is refused and changes nothing", async () => {
      await registerAndActivate(seedUser);
      await deleteAllEmails();
      const firstLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      const secondLogin = await loginUser({ email: seedUser.email, password: seedUser.password }, "other-agent");
      const before = await storedState(seedUser.email);

      const response = await updateUser(
        seedUser.username,
        { username: "renamed", password: "newPassword123", email: "new@gmail.com" },
        extractSessionCookie(firstLogin),
      );

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
      expect(await storedState(seedUser.email)).toEqual(before);
      expect(before.user.username).toBe(seedUser.username);
      const renamed = await DB.query(`SELECT id FROM users WHERE LOWER(username) = LOWER($1);`, ["renamed"]);
      expect(renamed.rows).toHaveLength(0);
      const newEmail = await DB.query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1);`, ["new@gmail.com"]);
      expect(newEmail.rows).toHaveLength(0);
      expect(await listEmails()).toHaveLength(0);
      expect((await getCurrentUser(extractSessionCookie(secondLogin), { "User-Agent": "other-agent" })).status).toBe(
        200,
      );
      expect((await getCurrentUser(extractSessionCookie(firstLogin))).status).toBe(200);
      const oldLogin = await loginUser({ email: seedUser.email, password: seedUser.password });
      expect(oldLogin.status).toBe(200);
      const newLogin = await loginUser({ email: seedUser.email, password: "newPassword123" });
      expect(newLogin.status).toBe(401);
    });
  });

  afterAll(async () => {
    await DB_POOL.end();
  });
});
