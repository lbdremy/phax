// Rspress config for phax.run. It renders site/generated/www/docs, which
// `pnpm site:build` (site/build/site.ts) writes from site/www/pages.ts, into
// site/www/doc_build, with the nav site/build/www.ts gives the page map. It
// shares the docs' theme (site/theme), whose home layout renders phax.run's
// marketing home from the home page's `marketingHome` frontmatter (only
// phax.run's home has it). The meta description is the person pitch; link
// previews name phax.run's page URLs and the same social card. No search,
// llms.txt, last-updated, edit links, analytics or remote resource.
import { resolve } from "node:path";
import { defineConfig } from "@rspress/core";
import { DARK_MODE } from "../theme/appearance.js";
import pageMap from "../www/pages.js";
import { THEME_CSS } from "./generate.js";
import { socialHead } from "./og.js";
import { PERSON_PITCH } from "./positioning.js";
import { WWW_ORIGIN, readPackageVersion, wwwNavigation } from "./www.js";

const SITE_DIR = resolve(import.meta.dirname, "..");
const GENERATED_DIR = resolve(SITE_DIR, "generated/www");
const navigation = wwwNavigation(pageMap, readPackageVersion(resolve(SITE_DIR, "../package.json")));

export default defineConfig({
  root: resolve(GENERATED_DIR, "docs"),
  outDir: resolve(SITE_DIR, "www/doc_build"),
  title: "phax",
  description: PERSON_PITCH,
  siteOrigin: WWW_ORIGIN,
  head: socialHead(WWW_ORIGIN),
  // One URL per page: /tech-leads, never /tech-leads.html.
  route: { cleanUrls: true },
  logo: { dark: "/logo.svg", light: "/logo-light.svg" },
  logoText: "phax",
  icon: "/logo.svg",
  globalStyles: resolve(GENERATED_DIR, THEME_CSS),
  themeDir: resolve(SITE_DIR, "theme"),
  lang: "en",
  search: false,
  // No llms.txt, llms-full.txt or Markdown twins: docs.phax.run serves the agents.
  llms: false,
  markdown: {
    // Links are emitted as the page map wrote them; site/build checks its own.
    link: { checkDeadLinks: false, checkAnchors: false },
  },
  themeConfig: {
    nav: [...navigation.nav],
    socialLinks: [...navigation.socialLinks],
    lastUpdated: false,
    darkMode: DARK_MODE,
  },
});
