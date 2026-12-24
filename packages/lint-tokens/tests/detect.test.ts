import { describe, expect, it } from "vitest";

import { detectOptions } from "../src/config.js";
import { declarations, detect, isColorProperty } from "../src/detect.js";

const options = detectOptions({});
const values = (text: string, named = false, prose = false) =>
  detect(text, named, options, prose).map((m) => `${m.rule} ${m.value}`);

describe("hex colours", () => {
  it.each(["#fff", "#FFFA", "#0b0b0c", "#0b0b0c80"])("finds %s", (hex) => {
    expect(values(`1px solid ${hex}`)).toEqual([`color-hex ${hex}`]);
  });

  it.each([
    ["two digits", "#12"],
    ["five digits", "#12345"],
    ["a longer word", "#abcdefg"],
    ["an id with a hyphen", "#add-button"],
    ["an HTML entity", "&#123;"],
    ["a URL fragment", "/docs#add"],
    ["a template placeholder", "$#fff"],
  ])("ignores %s", (_, text) => {
    expect(values(text)).toEqual([]);
  });

  it("gives offsets into the text", () => {
    expect(detect("a #fff b", false, options)).toEqual([
      { rule: "color-hex", start: 2, end: 6, value: "#fff" },
    ]);
  });

  describe("in free text", () => {
    it("takes a digits-only short hex for an issue number", () => {
      expect(values("the #145 fix", false, true)).toEqual([]);
      expect(values("issue #1234", false, true)).toEqual([]);
    });

    it("still finds it when it is the whole text", () => {
      expect(values("#333", false, true)).toEqual(["color-hex #333"]);
    });

    it("still finds a hex with letters, or a six-digit one", () => {
      expect(values("fill #abc or #000000", false, true)).toEqual([
        "color-hex #abc",
        "color-hex #000000",
      ]);
    });
  });
});

describe("colour functions", () => {
  it.each([
    "rgb(0 0 0 / 0.4)",
    "rgba(255, 255, 255, 0.5)",
    "hsl(210 40% 50%)",
    "hsla(210, 40%, 50%, 1)",
    "oklch(0.7 0.1 200)",
    "oklab(0.5 0.1 -0.1)",
    "color(display-p3 1 0 0)",
    "lab(50% 40 59)",
    "lch(52% 72 56)",
    "hwb(194 0% 0%)",
    "RGB(1, 2, 3)",
  ])("finds %s", (fn) => {
    expect(values(`0 0 2px ${fn}`)).toEqual([`color-function ${fn}`]);
  });

  it("takes nested parentheses into the value", () => {
    expect(values("rgb(calc(1 + 1) 2 3)")).toEqual(["color-function rgb(calc(1 + 1) 2 3)"]);
  });

  it.each([
    "rgb(var(--accent) / 50%)",
    "oklch(from var(--accent) l c h / 0.5)",
    "rgb()",
    "colorize(1)",
    "background-color(1)",
  ])("ignores %s, which is built from a token or not a colour", (text) => {
    expect(values(text)).toEqual([]);
  });
});

describe("named colours", () => {
  it("count only where the caller says the text is a colour value", () => {
    expect(values("1px solid black")).toEqual([]);
    expect(values("1px solid black", true)).toEqual(["color-named black"]);
  });

  it("match whole words, in any case", () => {
    expect(values("White", true)).toEqual(["color-named White"]);
    expect(values("redirect reddish var(--red) red-500", true)).toEqual([]);
  });

  it("leave transparent and currentColor alone", () => {
    expect(values("transparent currentColor inherit", true)).toEqual([]);
  });
});

describe("Tailwind arbitrary colours", () => {
  it.each([
    "bg-[#fff]",
    "text-[rgb(1,2,3)]",
    "border-[color:var(--x)]",
    "border-t-[#0b0b0c]",
    "ring-offset-[hsl(0_0%_0%)]",
    "shadow-[0_0_0_1px_#fff]",
    "fill-[red]",
    "decoration-[oklch(0.5_0.1_200)]",
  ])("finds %s", (cls) => {
    expect(values(`flex ${cls} p-2`)).toEqual([`tailwind-color ${cls}`]);
  });

  it("finds them behind variants and with an opacity modifier, reporting the utility", () => {
    expect(values("hover:bg-[#fff]/50 md:dark:text-[#000]")).toEqual([
      "tailwind-color bg-[#fff]",
      "tailwind-color text-[#000]",
    ]);
    expect(values("data-[state=open]:bg-[#fff] [&>svg]:text-[red]")).toEqual([
      "tailwind-color bg-[#fff]",
      "tailwind-color text-[red]",
    ]);
  });

  it("finds arbitrary properties", () => {
    expect(values("[color:red] [--brand:#123456] [background-color:rgb(0_0_0)]")).toEqual([
      "tailwind-color [color:red]",
      "tailwind-color [--brand:#123456]",
      "tailwind-color [background-color:rgb(0_0_0)]",
    ]);
  });

  it("reports the class once, not again for the hex inside it", () => {
    expect(detect("bg-[#fff]", false, options)).toHaveLength(1);
  });

  it.each([
    "bg-[var(--x)]",
    "bg-(--brand)",
    "bg-accent/50",
    "grid-cols-[7rem_minmax(0,1fr)]",
    "[mask-type:luminance]",
    "[&:hover]:underline",
  ])("ignores %s", (cls) => {
    expect(values(cls)).toEqual([]);
  });
});

describe("Tailwind arbitrary spacing", () => {
  it.each([
    "p-[13px]",
    "gap-[0.7rem]",
    "m-[3px]",
    "-m-[3px]",
    "px-[2px]",
    "gap-x-[1.5em]",
    "space-y-[10%]",
    "mt-[calc(100%-2px)]",
    "p-[length:4px]",
  ])("finds %s", (cls) => {
    expect(values(`md:${cls}`)).toEqual([`tailwind-spacing ${cls}`]);
  });

  it.each(["p-[0px]", "p-[0]", "p-[var(--gutter)]", "w-[13px]", "h-[2px]", "p-2"])(
    "ignores %s",
    (cls) => {
      expect(values(cls)).toEqual([]);
    },
  );

  it("takes a list of allowed values", () => {
    const allowing = detectOptions({ rules: { "tailwind-spacing": { allow: ["1px"] } } });
    expect(detect("p-[1px] p-[2px]", false, allowing).map((m) => m.value)).toEqual(["p-[2px]"]);
  });

  it("takes its own list of utilities", () => {
    const sizing = detectOptions({ rules: { "tailwind-spacing": { utilities: ["w", "h"] } } });
    expect(detect("p-[3px] w-[3px]", false, sizing).map((m) => m.value)).toEqual(["w-[3px]"]);
  });

  it("can be turned off", () => {
    const off = detectOptions({ rules: { "tailwind-spacing": false } });
    expect(detect("p-[3px] bg-[#fff]", false, off).map((m) => m.value)).toEqual(["bg-[#fff]"]);
  });
});

describe("Tailwind arbitrary font sizes", () => {
  it.each([
    "text-[11px]",
    "text-[13px]",
    "text-[0.8rem]",
    "text-[length:14px]",
    "text-[clamp(1rem,2vw,2rem)]",
  ])("finds %s", (cls) => {
    expect(values(`font-mono ${cls} tabular-nums`)).toEqual([`tailwind-font-size ${cls}`]);
  });

  it("finds one behind variants and with a line-height modifier", () => {
    expect(values("md:text-[13px]/5")).toEqual(["tailwind-font-size text-[13px]"]);
  });

  it.each(["text-xs", "text-[var(--step-1)]", "text-[0px]", "text-(--step-1)"])(
    "ignores %s",
    (cls) => {
      expect(values(cls)).toEqual([]);
    },
  );

  it("still reports a colour in text-[…] as a colour", () => {
    expect(values("text-[#fff] text-[color:var(--x)]")).toEqual([
      "tailwind-color text-[#fff]",
      "tailwind-color text-[color:var(--x)]",
    ]);
  });

  it("takes a list of allowed values", () => {
    const allowing = detectOptions({ rules: { "tailwind-font-size": { allow: ["11px"] } } });
    expect(detect("text-[11px] text-[13px]", false, allowing).map((m) => m.value)).toEqual([
      "text-[13px]",
    ]);
  });

  it("can be turned off", () => {
    const off = detectOptions({ rules: { "tailwind-font-size": false } });
    expect(detect("text-[11px]", false, off)).toEqual([]);
  });
});

describe("Tailwind arbitrary radii", () => {
  it.each([
    "rounded-[2px]",
    "rounded-[1px]",
    "rounded-t-[2px]",
    "rounded-tl-[0.3rem]",
    "rounded-ee-[4px]",
    "rounded-[50%]",
  ])("finds %s", (cls) => {
    expect(values(`flex ${cls}`)).toEqual([`tailwind-radius ${cls}`]);
  });

  it.each(["rounded", "rounded-sm", "rounded-full", "rounded-[var(--radius)]", "rounded-[0px]"])(
    "ignores %s",
    (cls) => {
      expect(values(cls)).toEqual([]);
    },
  );

  it("takes its own list of utilities", () => {
    const only = detectOptions({ rules: { "tailwind-radius": { utilities: ["rounded-t"] } } });
    expect(detect("rounded-[2px] rounded-t-[2px]", false, only).map((m) => m.value)).toEqual([
      "rounded-t-[2px]",
    ]);
  });

  it("can be turned off", () => {
    const off = detectOptions({ rules: { "tailwind-radius": false } });
    expect(detect("rounded-[2px]", false, off)).toEqual([]);
  });
});

describe("rules can be turned off one at a time", () => {
  it.each([
    ["color-hex", "#fff"],
    ["color-function", "rgb(1 2 3)"],
    ["tailwind-color", "bg-[#fff]"],
  ] as const)("%s", (rule, text) => {
    const off = detectOptions({ rules: { [rule]: false } });
    expect(detect(text, true, off).filter((m) => m.rule === rule)).toEqual([]);
  });

  it("color-named", () => {
    const off = detectOptions({ rules: { "color-named": false } });
    expect(detect("red", true, off)).toEqual([]);
  });
});

describe("isColorProperty", () => {
  it.each([
    "color",
    "backgroundColor",
    "background-color",
    "background",
    "borderColor",
    "border",
    "borderTop",
    "border-inline-start",
    "fill",
    "stroke",
    "stopColor",
    "tintColor",
    "placeholderTextColor",
    "boxShadow",
    "outline",
    "--accent",
  ])("%s takes a colour", (name) => {
    expect(isColorProperty(name)).toBe(true);
  });

  it.each(["variant", "tone", "padding", "borderRadius", "borderWidth", "colorScheme", "font"])(
    "%s does not",
    (name) => {
      expect(isColorProperty(name)).toBe(false);
    },
  );
});

describe("declarations", () => {
  it("finds property: value pairs and the offset of each value", () => {
    const text = ".a{color: red; --x:#fff}";
    expect(declarations(text)).toEqual([
      { property: "color", value: "red", start: 10 },
      { property: "--x", value: "#fff", start: 19 },
    ]);
  });

  it("does not take a selector or a media query for one", () => {
    expect(declarations("a:hover{x:1}")).toEqual([{ property: "x", value: "1", start: 10 }]);
    expect(declarations("@media (prefers-color-scheme: dark) { }")).toEqual([]);
  });
});
