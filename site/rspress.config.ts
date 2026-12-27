// Rspress config for docs.phax.run. It renders site/generated/docs, which
// `pnpm site:build` (site/build/site.ts) writes from the repository's docs,
// and takes the nav and sidebar from site/generated/site.json, so nothing is
// computed here. Local search only; no last-updated, edit links, analytics or
// remote resource. The identity: dark first, the theme CSS generated from
// site/theme/tokens.ts, the logo (the dark-accent file is the favicon)
// beside the lowercase wordmark, site/theme/index.tsx's home, and the social
// card (site/build/og.ts) in every page's link-preview tags. The meta
// description is the person pitch (README.md's opening); llms.txt opens with
// the agent pitch instead, through site/build/llms.ts's renderer.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type UserConfig } from "@rspress/core";
import { THEME_CSS, type SiteJson } from "./build/generate.js";
import { renderLlmsTxt } from "./build/llms.js";
import { SITE_ORIGIN, socialHead } from "./build/og.js";
import { colourShellLine, isShell, type ShellNode } from "./build/shellColours.js";
import { DARK_MODE } from "./theme/appearance.js";
import { GITHUB_SVG } from "./theme/strokes.js";

const SITE_JSON = resolve(import.meta.dirname, "generated/site.json");

if (!existsSync(SITE_JSON)) {
  throw new Error(`${SITE_JSON} is missing: run pnpm site:build`);
}
const site = JSON.parse(readFileSync(SITE_JSON, "utf8")) as SiteJson;

export default defineConfig({
  root: resolve(import.meta.dirname, "generated/docs"),
  outDir: resolve(import.meta.dirname, "doc_build"),
  title: "phax",
  description: site.description,
  siteOrigin: SITE_ORIGIN,
  head: socialHead(),
  // One URL per page: /guide/run, never /guide/run.html.
  route: { cleanUrls: true },
  logo: { dark: "/logo.svg", light: "/logo-light.svg" },
  logoText: "phax",
  icon: "/logo.svg",
  globalStyles: resolve(import.meta.dirname, "generated", THEME_CSS),
  themeDir: resolve(import.meta.dirname, "theme"),
  lang: "en",
  search: { codeBlocks: true },
  // llms.txt, llms-full.txt and a .md twin of every page, for coding agents;
  // llms.txt opens with the agent pitch.
  llms: { llmsTxt: renderLlmsTxt },
  markdown: {
    // Links are emitted as the sources wrote them; site/build checks its own.
    link: { checkDeadLinks: false, checkAnchors: false },
    shiki: {
      transformers: [
        {
          name: "phax-shell-colours",
          line(node) {
            if (isShell(this.options.lang)) colourShellLine(node as ShellNode);
          },
        },
      ],
    },
  },
  themeConfig: {
    nav: site.nav as NonNullable<NonNullable<UserConfig["themeConfig"]>["nav"]>,
    sidebar: site.sidebar as NonNullable<NonNullable<UserConfig["themeConfig"]>["sidebar"]>,
    socialLinks: site.socialLinks.map((link) =>
      link.icon === "github" ? { ...link, icon: { svg: GITHUB_SVG } } : link,
    ),
    lastUpdated: false,
    darkMode: DARK_MODE,
  },
});
