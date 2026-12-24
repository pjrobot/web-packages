# @peterramsay/user-cli

Plumbing for the scripts that create accounts and reset passwords on a server. The app keeps
what it does with the password; this reads it.

```ts
import { arg, readNewPassword, rejectPasswordArgument, runCli } from "@peterramsay/user-cli";

runCli(async () => {
  rejectPasswordArgument("APP_ADMIN_PASSWORD");
  const email = arg("email");
  if (!email) throw new Error("Usage: create-admin --email <email>");
  const password = await readNewPassword({ envName: "APP_ADMIN_PASSWORD", minLength: 10 });
  // ... create the account
});
```

| Export                                                           | Does                                                                                                                                                        |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arg(name, argv?)`                                               | The value after `--name`, or `undefined`.                                                                                                                   |
| `hasFlag(name, argv?)`                                           | Whether `--name` or `--name=…` was passed.                                                                                                                  |
| `rejectPasswordArgument(envName, { flag?, argv? })`              | Throws if `--password` was passed, telling the person to treat it as exposed. Never repeats the value.                                                      |
| `readNewPassword({ envName, minLength, env?, isTTY?, prompt? })` | The variable if set; otherwise prompts twice without echo. Throws with no terminal and no variable rather than wait on stdin. Checks `minLength`.           |
| `promptHidden(question, { input?, output? })`                    | One line, not echoed.                                                                                                                                       |
| `runCli(main, { exit? })`                                        | Runs `main`, prints a thrown error's message, sets the exit code; `exit: true` also exits once done, for a database pool that would keep the process alive. |

The rule this enforces: a password is prompted for twice without echo or read from an
environment variable, never passed as an argument, where it lands in shell history and is
visible in `ps`.
