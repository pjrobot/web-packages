/**
 * Plumbing for the operational scripts that create accounts and reset passwords on a server:
 * reading `--name value` arguments, and reading a new password without ever taking it as one.
 *
 * What each app does with the password (better-auth's internal adapter in one, its admin
 * plugin in another) stays in the app.
 *
 * The rule this enforces: a password is prompted for twice without echo, or read from an
 * environment variable. It is never an argument, where it would land in shell history and be
 * readable in `ps` by every user on the machine.
 */
import { createInterface } from "node:readline";

/** The value after `--<name>`, or undefined when the flag is absent or last. */
export function arg(name: string, argv: readonly string[] = process.argv): string | undefined {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? undefined : argv[index + 1];
}

/** Whether `--<name>` was passed, as `--name value` or `--name=value`. */
export function hasFlag(name: string, argv: readonly string[] = process.argv): boolean {
  return argv.some((a) => a === `--${name}` || a.startsWith(`--${name}=`));
}

/**
 * Throws if the password was passed as an argument. Refused loudly rather than ignored: by the
 * time the script runs, the value is already in the shell's history, and the person should know
 * to change it. The message never repeats the value.
 */
export function rejectPasswordArgument(
  envName: string,
  options: { flag?: string; argv?: readonly string[] } = {},
): void {
  const flag = options.flag ?? "password";
  if (hasFlag(flag, options.argv)) {
    throw new Error(
      `--${flag} is no longer accepted: an argument is visible in shell history and in ps. Leave it off to be prompted, or set ${envName}. If the value you just typed is a real password, treat it as exposed.`,
    );
  }
}

export interface PromptStreams {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
}

/** Asks `question` and reads one line without echoing what is typed. */
export function promptHidden(question: string, streams: PromptStreams = {}): Promise<string> {
  const input = streams.input ?? process.stdin;
  const output = streams.output ?? process.stdout;
  return new Promise((resolve) => {
    const rl = createInterface({ input, output, terminal: true });
    // readline has no public "don't echo" switch; its output hook is the documented-by-usage
    // way to mute it.
    const out = rl as unknown as { _writeToOutput: (s: string) => void };
    const write = out._writeToOutput;
    rl.question(question, (answer) => {
      rl.close();
      output.write("\n");
      resolve(answer);
    });
    // Echo the prompt itself, nothing typed after it.
    out._writeToOutput = (s: string) => {
      if (s.startsWith(question)) write.call(rl, question);
    };
  });
}

export interface ReadNewPasswordOptions {
  /** The environment variable automation supplies the password in, e.g. `MYAPP_ADMIN_PASSWORD`. */
  envName: string;
  /** The shortest password accepted. Each app passes the floor its auth config enforces. */
  minLength: number;
  /** Where the variable is read from. Defaults to `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
  /**
   * Whether there is a terminal to prompt on. Defaults to `process.stdin.isTTY`. Without one,
   * and without the variable, this throws instead of waiting on stdin.
   */
  isTTY?: boolean;
  /** Reads one hidden line. Defaults to {@link promptHidden}; replaced in tests. */
  prompt?: (question: string) => Promise<string>;
}

/**
 * A new password: the `envName` variable if it is set (for automation), otherwise prompted for
 * twice without echo. Checked against `minLength` before anything else happens, and never
 * included in an error message.
 */
export async function readNewPassword(options: ReadNewPasswordOptions): Promise<string> {
  const env = options.env ?? process.env;
  const isTTY = options.isTTY ?? process.stdin.isTTY === true;
  const prompt = options.prompt ?? ((question: string) => promptHidden(question));

  const fromEnv = env[options.envName];
  if (fromEnv === undefined && !isTTY) {
    // Without a terminal there is nobody to prompt and nothing to stop the input being echoed
    // or read from a pipe by accident; say what to do instead of waiting on stdin.
    throw new Error(
      `No terminal to prompt for a password on. Run this interactively, or set ${options.envName}.`,
    );
  }
  const password = fromEnv ?? (await prompt("Password: "));
  if (password.length < options.minLength) {
    throw new Error(`Password must be at least ${options.minLength} characters.`);
  }
  if (fromEnv === undefined && (await prompt("Again: ")) !== password) {
    throw new Error("The two passwords did not match.");
  }
  return password;
}

/**
 * Runs a script's `main`, printing a thrown error's message (not its stack) and setting a
 * failing exit code. With `exit: true` it also exits once `main` settles, for scripts whose
 * database pool would otherwise keep the process alive.
 */
export function runCli(main: () => Promise<void>, options: { exit?: boolean } = {}): void {
  main()
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => {
      if (options.exit) process.exit(process.exitCode ?? 0);
    });
}
