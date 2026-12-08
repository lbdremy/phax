// The sites' Rspress theme (`themeDir` of both configs): the stock theme, with
// the home layout replaced by phax.run's marketing home
// (site/theme/MarketingHome.tsx, frontmatter `phaxSite: www` from
// site/build/www.ts). docs.phax.run has no home layout of its own: its `/` is
// a documentation page that opens on its contents.
import type { ReactElement } from "react";
import { MarketingHome } from "./MarketingHome.js";
import "./home.css";

export function HomeLayout(): ReactElement | null {
  return <MarketingHome />;
}

export * from "@rspress/core/theme-original";
