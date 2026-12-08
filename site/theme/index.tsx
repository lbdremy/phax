// The sites' Rspress theme (`themeDir` of both configs): the stock theme,
// with a docs home whose hero plays a run where Rspress shows an image, gives
// the install command above its actions and the video under them, the golden
// path drawn under the hero and following that run, and the page's own Markdown (the README's intro
// and quickstart) under the features, which Rspress's home leaves out. A
// phax.run page (frontmatter `phaxSite: www`, site/build/www.ts) keeps
// Rspress's own hero and home layout.
import { useFrontmatter } from "@rspress/core/runtime";
import {
  DocContent,
  HomeHero as BasicHomeHero,
  HomeLayout as BasicHomeLayout,
  type HomeHeroProps,
} from "@rspress/core/theme-original";
import type { ReactElement } from "react";
import { GoldenPath } from "./GoldenPath.js";
import { InstallCommand } from "./InstallCommand.js";
import { LiveRun } from "./LiveRun.js";
import { LiveRunPlayback } from "./playback.js";
import { WatchVideo } from "./WatchVideo.js";
import "./home.css";

/** True on a phax.run page. */
function useWww(): boolean {
  const { frontmatter } = useFrontmatter();
  return frontmatter["phaxSite"] === "www";
}

export function HomeHero(props: HomeHeroProps): ReactElement {
  if (useWww()) return <BasicHomeHero {...props} />;
  return (
    <BasicHomeHero
      {...props}
      beforeHeroActions={<InstallCommand />}
      afterHeroActions={<WatchVideo />}
      image={<LiveRun />}
    />
  );
}

export function HomeLayout(): ReactElement {
  const content = (
    <div className="phax-home-doc rp-doc rspress-doc">
      <DocContent components={undefined} />
    </div>
  );
  if (useWww()) return <BasicHomeLayout afterFeatures={content} />;
  return (
    <LiveRunPlayback>
      <BasicHomeLayout afterHero={<GoldenPath />} afterFeatures={content} />
    </LiveRunPlayback>
  );
}

export * from "@rspress/core/theme-original";
