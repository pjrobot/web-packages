# @peterramsay/auth-users

Create a password login and reset a forgotten password, for apps whose better-auth config
closes sign-up and sends no email. Use it from the account scripts and the e2e setup;
`@peterramsay/user-cli` reads the password.

```ts
import { createPasswordUser, resetPassword, hasRole } from "@peterramsay/auth-users";
import { arg, readNewPassword, runCli } from "@peterramsay/user-cli";

runCli(
  async () => {
    const auth = createAuth(getDb());
    const password = await readNewPassword({ envName: "APP_PASSWORD", minLength: 10 });
    await createPasswordUser(auth, { email: arg("email")!, name: arg("name")!, password });
    // or: await resetPassword(auth, email, password, { allow: hasRole("admin") });
  },
  { exit: true },
);
```

| Export                                                         | Does                                                                                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createPasswordUser(auth, { email, name, password, fields? })` | Creates the user, email verified, and its credential account, hashing first. `fields` sets further columns, such as the admin plugin's `role`. Returns `{ id }`.                                  |
| `resetPassword(auth, email, password, { allow? })`             | Sets a new password, adding a credential account to a social-only user, then deletes every session the account has. `allow` limits which accounts can be reset. Returns `{ userId }`.             |
| `hasRole(role)`                                                | An `allow` for accounts whose `role` list includes `role`.                                                                                                                                        |
| `normalizeEmail(email)`                                        | Trimmed and lower-cased, as better-auth stores it.                                                                                                                                                |
| `AccountError`                                                 | What both throw, with a `reason`: `exists`, `unknown-email`, `not-allowed`, `too-short`, `too-long` or `not-created` (a database hook refused the user). The message never contains the password. |

`auth` is the app's better-auth instance, or anything with its `$context`. The password limits
are read from that context, so they are the ones the app's `emailAndPassword` config sets.

## Why not better-auth's endpoints

With `emailAndPassword.disableSignUp`, better-auth refuses `signUpEmail` in-process as well as
over HTTP, and `setUserPassword` needs a signed-in admin even in-process, which is what someone
who lost their password lacks. These functions make the same internal-adapter calls those
endpoints make, so the hash stays in better-auth's format and database hooks still run.

Works with better-auth 1.6 and 1.7: the context is typed by the parts used, not by one release's
`Auth` type. The tests run against a real better-auth 1.7.29 on its in-memory adapter.
