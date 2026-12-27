// The site's Rspress theme (rspress.config.ts `themeDir`): the stock theme,
// with the home's list of topics (site/build/generate.ts, `homeBody`) laid
// out as cards by home.css.
import { useFrontmatter } from "@rspress/core/runtime";
import { DocContent as BasicDocContent } from "@rspress/core/theme-original";
import type { ComponentProps, ReactElement } from "react";
import "./home.css";
import "./shape.css";

export function DocContent(props: ComponentProps<typeof BasicDocContent>): ReactElement {
  const { frontmatter } = useFrontmatter();
  const content = <BasicDocContent {...props} />;
  return frontmatter["home"] === true ? <div className="phax-home">{content}</div> : content;
}

export * from "@rspress/core/theme-original";
// Our own win over the stock ones of the same name.
export { IconMoon, IconSun } from "./icons.js";
