import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import {
  arg,
  hasFlag,
  promptHidden,
  readNewPassword,
  rejectPasswordArgument,
} from "../src/index.js";

const argv = ["node", "create-user.ts", "--email", "you@example.com", "--name"];

describe("arg", () => {
  it("returns the value after the flag", () => {
    expect(arg("email", argv)).toBe("you@example.com");
  });

  it("returns undefined for a missing flag or one with nothing after it", () => {
    expect(arg("household", argv)).toBeUndefined();
    expect(arg("name", argv)).toBeUndefined();
  });

  it("does not read --flag=value, as neither app's scripts did", () => {
    expect(arg("email", ["--email=you@example.com"])).toBeUndefined();
  });
});

describe("hasFlag", () => {
  it("sees both --flag value and --flag=value", () => {
    expect(hasFlag("password", ["--password", "x"])).toBe(true);
    expect(hasFlag("password", ["--password=x"])).toBe(true);
    expect(hasFlag("password", ["--passwords"])).toBe(false);
    expect(hasFlag("password", ["--email", "password"])).toBe(false);
  });
});

describe("rejectPasswordArgument", () => {
  it("throws, names the variable, and never repeats the value", () => {
    for (const given of [
      ["--password", "hunter2-on-the-command-line"],
      ["--password=hunter2-on-the-command-line"],
    ]) {
      const call = () => rejectPasswordArgument("APP_PASSWORD", { argv: given });
      expect(call).toThrow(/--password is no longer accepted/);
      expect(call).toThrow(/APP_PASSWORD/);
      expect(call).not.toThrow(/hunter2/);
    }
  });

  it("does nothing when the flag is absent", () => {
    expect(() => rejectPasswordArgument("APP_PASSWORD", { argv })).not.toThrow();
  });
});

describe("readNewPassword", () => {
  const prompts = (...answers: string[]) => {
    const asked: string[] = [];
    return {
      asked,
      prompt: async (question: string) => {
        asked.push(question);
        const answer = answers.shift();
        if (answer === undefined) throw new Error("asked once too often");
        return answer;
      },
    };
  };

  it("takes the variable without prompting, even with no terminal", async () => {
    const { asked, prompt } = prompts();
    await expect(
      readNewPassword({
        envName: "APP_PASSWORD",
        minLength: 10,
        env: { APP_PASSWORD: "long-enough-for-the-floor" },
        isTTY: false,
        prompt,
      }),
    ).resolves.toBe("long-enough-for-the-floor");
    expect(asked).toEqual([]);
  });

  it("rejects a short password from the variable without echoing it", async () => {
    const read = readNewPassword({
      envName: "APP_PASSWORD",
      minLength: 10,
      env: { APP_PASSWORD: "short1" },
      isTTY: false,
    });
    await expect(read).rejects.toThrow("Password must be at least 10 characters.");
    await expect(read).rejects.not.toThrow(/short1/);
  });

  it("says what to do when there is no terminal and no variable", async () => {
    const { asked, prompt } = prompts();
    await expect(
      readNewPassword({ envName: "APP_PASSWORD", minLength: 10, env: {}, isTTY: false, prompt }),
    ).rejects.toThrow(/No terminal to prompt.*APP_PASSWORD/);
    expect(asked).toEqual([]);
  });

  it("prompts twice on a terminal and returns the password when both match", async () => {
    const { asked, prompt } = prompts("correct horse battery", "correct horse battery");
    await expect(
      readNewPassword({ envName: "APP_PASSWORD", minLength: 10, env: {}, isTTY: true, prompt }),
    ).resolves.toBe("correct horse battery");
    expect(asked).toEqual(["Password: ", "Again: "]);
  });

  it("refuses two different answers", async () => {
    const { prompt } = prompts("correct horse battery", "correct horse staple");
    await expect(
      readNewPassword({ envName: "APP_PASSWORD", minLength: 10, env: {}, isTTY: true, prompt }),
    ).rejects.toThrow("The two passwords did not match.");
  });

  it("checks the length before asking a second time", async () => {
    const { asked, prompt } = prompts("short");
    await expect(
      readNewPassword({ envName: "APP_PASSWORD", minLength: 10, env: {}, isTTY: true, prompt }),
    ).rejects.toThrow("Password must be at least 10 characters.");
    expect(asked).toEqual(["Password: "]);
  });
});

describe("promptHidden", () => {
  it("writes the question but not what is typed", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let written = "";
    output.on("data", (chunk: Buffer) => {
      written += chunk.toString();
    });

    const answer = promptHidden("Password: ", { input, output });
    input.write("s3cret-typed-here\n");

    await expect(answer).resolves.toBe("s3cret-typed-here");
    expect(written).toContain("Password: ");
    expect(written).not.toContain("s3cret");
  });
});
