// The phax identity tokens, the single source of the site's palette: the
// generator renders site/generated/theme.css from themeCss(), and the contrast
// test reads THEMES, so a value cannot pass the test while shipping something
// else. Dark is the default theme (site/theme/appearance.ts). Bright gold on
// neutral graphite, the golden path: gold is an accent only (rules, focus
// rings, the logo, highlights); light links are bronze; warnings are
// vermilion, never gold. A gold accent must stand out from the background, so
// the light theme's is a bronze; large gold surfaces (the primary button, the
// phases, the glow) take the fill instead, the bright gold in both themes, with
// dark text on it. What is thick shines as metal (METAL).

export type ThemeName = "dark" | "light";

/** What a token is used for, which sets the contrast it must reach. */
export type TokenRole =
  | "background"
  | "running text"
  | "secondary"
  | "link"
  | "gold accent"
  | "gold fill"
  | "text on fill"
  | "warning";

export type TokenName =
  | "bg"
  | "bgSoft"
  | "text1"
  | "text2"
  | "link"
  | "brand"
  | "fill"
  | "fillText"
  | "warning";

export type Theme = Readonly<Record<TokenName, string>>;

export const TOKEN_ROLES: Readonly<Record<TokenName, TokenRole>> = {
  bg: "background",
  bgSoft: "background",
  text1: "running text",
  text2: "secondary",
  link: "link",
  brand: "gold accent",
  fill: "gold fill",
  fillText: "text on fill",
  warning: "warning",
};

export const THEMES: Readonly<Record<ThemeName, Theme>> = {
  dark: {
    bg: "#0F0F11",
    bgSoft: "#18181B",
    text1: "#EDEDEF",
    text2: "#A1A1AA",
    link: "#E9C46A",
    brand: "#E2B33C",
    fill: "#E2B33C",
    fillText: "#0F0F11",
    warning: "#FF6A4D",
  },
  light: {
    bg: "#F5F5F4",
    bgSoft: "#EAEAE8",
    text1: "#18181B",
    text2: "#57575E",
    link: "#733D00",
    brand: "#BD7200",
    fill: "#E2B33C",
    fillText: "#18181B",
    warning: "#BF3317",
  },
};

/**
 * The curve of every box: the logo's outer one, 5 plus half its stroke, at the
 * size where that stroke is 3px as the site's gold rules are. A small label
 * (inline code, a badge, a key) takes about half of it.
 */
const CURVE = "6.5px";
const CURVE_SMALL = "3px";

/**
 * The code blocks' syntax colours, which Rspress's Shiki emits as `--shiki-*`
 * variables: neutrals, and the metals with what they turn into. Gold for
 * keywords, commands and keys, verdigris for strings, cinnabar for constants
 * and options, azurite for parameters. Every colour is readable
 * on the code block's background (the theme's `bg`), which the contrast test
 * holds at 4.5:1.
 */
export type SyntaxToken =
  | "foreground"
  | "keyword"
  | "function"
  | "string"
  | "constant"
  | "parameter"
  | "comment"
  | "punctuation"
  | "deleted"
  | "inserted";

export const SYNTAX: Readonly<Record<ThemeName, Readonly<Record<SyntaxToken, string>>>> = {
  dark: {
    foreground: "#EDEDEF",
    keyword: "#E2B33C",
    function: "#E2B33C",
    string: "#4CC2A5",
    constant: "#FF6A4D",
    parameter: "#6EA8F5",
    comment: "#8B8B95",
    punctuation: "#A1A1AA",
    deleted: "#FF6A4D",
    inserted: "#4CC2A5",
  },
  light: {
    foreground: "#18181B",
    keyword: "#9C5A00",
    function: "#9C5A00",
    string: "#147564",
    constant: "#BF3317",
    parameter: "#1F5FB0",
    comment: "#6B6B73",
    punctuation: "#57575E",
    deleted: "#BF3317",
    inserted: "#147564",
  },
};

/**
 * Metal is flat until it shines: polished gold in the dark theme, bronze in the
 * light one. A plate is a thick surface (the primary button, the phases), whose
 * text must read on every stop; a bar is a stroke (the rail, the logo).
 */
export const METAL: Readonly<
  Record<
    ThemeName,
    {
      readonly plate: ReadonlyArray<string>;
      readonly bar: ReadonlyArray<string>;
      readonly lit: string;
      readonly shade: string;
    }
  >
> = {
  dark: {
    plate: ["#C4952A", "#D9AB38", "#EFCB66", "#FFF3C4", "#EFCB66", "#CFA032", "#C4952A"],
    bar: ["#A67A18", "#C99A2C", "#E6BD4E", "#FFF0B5", "#E6BD4E", "#BD8F25", "#A67A18"],
    lit: "#FFF6D4",
    shade: "#7D5A0E",
  },
  light: {
    plate: ["#C4803A", "#D3954A", "#E8B673", "#FBDCAA", "#E8B673", "#CC8A3F", "#C4803A"],
    bar: ["#8A4F16", "#B06A24", "#CF8F40", "#F2C27A", "#CF8F40", "#A86220", "#8A4F16"],
    lit: "#FFF3D6",
    shade: "#8A4F16",
  },
};

/** The metal's variables: each stop, which SVG gradients read, and the two CSS gradients. */
function metalVariables(theme: ThemeName): ReadonlyArray<readonly [string, string]> {
  const { plate, bar, lit, shade } = METAL[theme];
  return [
    ...plate.map((stop, index) => [`--phax-plate-${index}`, stop] as const),
    ...bar.map((stop, index) => [`--phax-bar-${index}`, stop] as const),
    ["--phax-plate", `linear-gradient(105deg, ${plate.join(", ")})`],
    ["--phax-bar", `linear-gradient(135deg, ${bar.join(", ")})`],
    ["--phax-metal-lit", lit],
    ["--phax-metal-shade", shade],
  ];
}

/** The `--shiki-*` variables of a theme's syntax colours. */
function syntaxVariables(syntax: Readonly<Record<SyntaxToken, string>>) {
  return [
    ["--shiki-foreground", syntax.foreground],
    ["--shiki-token-keyword", syntax.keyword],
    ["--shiki-token-function", syntax.function],
    ["--shiki-token-string", syntax.string],
    ["--shiki-token-string-expression", syntax.string],
    ["--shiki-token-constant", syntax.constant],
    ["--shiki-token-parameter", syntax.parameter],
    ["--shiki-token-comment", syntax.comment],
    ["--shiki-token-punctuation", syntax.punctuation],
    ["--shiki-token-link", syntax.keyword],
    ["--shiki-token-deleted", syntax.deleted],
    ["--shiki-token-inserted", syntax.inserted],
  ] as const;
}

/** The gold accent of each theme: the logo's stroke colour in that theme. */
export const GOLD_DARK = THEMES.dark.brand;
export const GOLD_LIGHT = THEMES.light.brand;
export const GOLD_TOKENS: ReadonlyArray<string> = [
  ...new Set([GOLD_DARK, GOLD_LIGHT, THEMES.dark.fill, THEMES.light.fill]),
];

/** The light theme's link colour. */
export const BRONZE = THEMES.light.link;

/** The @fontsource files the theme CSS imports: latin subset, bundled by Rspress. */
const FONT_IMPORTS: ReadonlyArray<string> = [
  "@fontsource/ibm-plex-sans/latin-400.css",
  "@fontsource/ibm-plex-sans/latin-600.css",
  "@fontsource/ibm-plex-mono/latin-400.css",
];

/**
 * Rspress v2's theme selectors. Its own variables sit in `:where(…)` (no
 * specificity) and its callout variables under `:root` and `.dark`; these
 * selectors outrank both.
 */
export const THEME_SELECTORS: Readonly<Record<ThemeName, string>> = {
  light: "html:not(.rp-dark)",
  dark: "html.rp-dark",
};

const FONT_FAMILIES = {
  "--rp-font-family-base":
    '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  "--rp-font-family-mono": '"IBM Plex Mono", Menlo, Monaco, Consolas, "Courier New", monospace',
};

/** Rspress's variables for one theme, `--name` → value, in output order. */
function themeVariables(theme: Theme): ReadonlyArray<readonly [string, string]> {
  const callout = (kind: "warning" | "danger"): ReadonlyArray<readonly [string, string]> => [
    [`--rp-container-${kind}-text`, theme.warning],
    [`--rp-container-${kind}-border`, `${theme.warning}66`],
    [`--rp-container-${kind}-bg`, `${theme.warning}1a`],
    [`--rp-container-${kind}-code-bg`, `${theme.warning}1a`],
  ];
  return [
    ["--rp-c-bg", theme.bg],
    ["--rp-c-bg-alt", theme.bg],
    ["--rp-c-bg-soft", theme.bgSoft],
    ["--rp-c-bg-mute", theme.bgSoft],
    ["--rp-c-text-0", theme.text1],
    ["--rp-c-text-1", theme.text1],
    ["--rp-c-text-2", theme.text2],
    // Inline code reads as running text, where Rspress gives it a blue.
    ["--rp-c-text-code", theme.text1],
    ["--rp-c-link", theme.link],
    ["--rp-c-brand", theme.brand],
    ["--rp-c-brand-light", theme.brand],
    ["--rp-c-brand-lighter", theme.brand],
    ["--rp-c-brand-dark", theme.brand],
    ["--rp-c-brand-darker", theme.brand],
    ["--rp-c-brand-tint", `${theme.fill}29`],
    ["--phax-c-fill", theme.fill],
    ["--phax-c-fill-text", theme.fillText],
    // The home's hero title and primary button fill with the gold, and its
    // background glows gold from the top right, across most of the hero,
    // where Rspress's default is a purple gradient.
    ["--rp-home-hero-title-bg", theme.brand],
    [
      "--rp-home-background-bg",
      `radial-gradient(80% 85% at 100% 0%, ${theme.fill}2e 0%, ${theme.fill}12 45%, transparent 100%)`,
    ],
    ["--phax-c-warning", theme.warning],
    // The warning callout and the caution/danger callouts (Rspress styles
    // caution with the danger variables) all warn in terracotta.
    ...callout("warning"),
    ...callout("danger"),
  ];
}

function block(selector: string, variables: ReadonlyArray<readonly [string, string]>): string {
  return [`${selector} {`, ...variables.map(([name, value]) => `  ${name}: ${value};`), "}"].join(
    "\n",
  );
}

/** site/generated/theme.css: fonts, both themes' variables, and the gold accents. */
export function themeCss(): string {
  return [
    "/* Generated from site/theme/tokens.ts by pnpm site:build. */",
    ...FONT_IMPORTS.map((path) => `@import "${path}";`),
    "",
    block(":root", Object.entries(FONT_FAMILIES)),
    "",
    block("html:root", [
      ["--rp-radius", CURVE],
      ["--rp-radius-small", CURVE],
      ["--rp-radius-large", CURVE],
      ["--phax-radius-label", CURVE_SMALL],
    ]),
    "",
    block(THEME_SELECTORS.light, [
      ...themeVariables(THEMES.light),
      ...syntaxVariables(SYNTAX.light),
      ...metalVariables("light"),
    ]),
    "",
    block(THEME_SELECTORS.dark, [
      ...themeVariables(THEMES.dark),
      ...syntaxVariables(SYNTAX.dark),
      ...metalVariables("dark"),
    ]),
    "",
    block(":focus-visible", [["outline", "2px solid var(--rp-c-brand)"]]),
    "",
    block(".rp-doc hr", [["border-color", "var(--rp-c-brand)"]]),
    "",
  ].join("\n");
}
