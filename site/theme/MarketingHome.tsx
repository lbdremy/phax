// phax.run's home (the `marketingHome` frontmatter site/build/www.ts writes),
// in order: the title as the page's h1, the tagline right under it, the person
// pitch, the install command and the docs link, the tour and the live run, the
// golden path under them following that run (GoldenPath.tsx), one overview per
// reader linking that reader's page, and the footer row. The build checks the
// built page against the positioning store.
import { useFrontmatter } from "@rspress/core/runtime";
import { Fragment, type ReactElement } from "react";
import type { WwwHomeLink, WwwOverview } from "../build/www.js";
import { GoldenPath } from "./GoldenPath.js";
import { InstallCommand } from "./InstallCommand.js";
import { LiveRun } from "./LiveRun.js";
import { LiveRunPlayback } from "./playback.js";
import { WatchVideo } from "./WatchVideo.js";

/** The frontmatter's `marketingHome`: the home's texts and links (the install, video and live run have their own keys). */
interface MarketingHomeContent {
  readonly title: string;
  readonly tagline: string;
  readonly pitch: string;
  readonly docs: WwwHomeLink;
  readonly overviews: ReadonlyArray<WwwOverview>;
  readonly footer: ReadonlyArray<WwwHomeLink>;
}

function isLink(value: unknown): value is WwwHomeLink {
  return (
    typeof value === "object" &&
    value !== null &&
    "text" in value &&
    typeof value.text === "string" &&
    "link" in value &&
    typeof value.link === "string"
  );
}

function isOverview(value: unknown): value is WwwOverview {
  return isLink(value) && "label" in value && typeof value.label === "string";
}

function isContent(value: unknown): value is MarketingHomeContent {
  return (
    typeof value === "object" &&
    value !== null &&
    "title" in value &&
    typeof value.title === "string" &&
    "tagline" in value &&
    typeof value.tagline === "string" &&
    "pitch" in value &&
    typeof value.pitch === "string" &&
    "docs" in value &&
    isLink(value.docs) &&
    "overviews" in value &&
    Array.isArray(value.overviews) &&
    value.overviews.every(isOverview) &&
    "footer" in value &&
    Array.isArray(value.footer) &&
    value.footer.every(isLink)
  );
}

export function MarketingHome(): ReactElement | null {
  const { frontmatter } = useFrontmatter();
  const home = frontmatter["marketingHome"];
  if (!isContent(home)) return null;
  return (
    <LiveRunPlayback>
      <div className="phax-www">
        <section className="phax-www__hero">
          <div className="phax-www__intro">
            <h1 className="phax-www__title">{home.title}</h1>
            <p className="phax-www__tagline">{home.tagline}</p>
            <p className="phax-www__pitch">{home.pitch}</p>
            <div className="phax-www__start">
              <InstallCommand />
              <a className="phax-www__docs" href={home.docs.link}>
                {home.docs.text}
              </a>
            </div>
            <WatchVideo />
          </div>
          <div className="phax-www__run">
            <LiveRun />
          </div>
        </section>
        <GoldenPath />
        <ul className="phax-www__overviews">
          {home.overviews.map((overview) => (
            <li key={overview.link}>
              <a className="phax-www__overview" href={overview.link}>
                <b>{overview.label}</b>
                <span>{overview.text}</span>
              </a>
            </li>
          ))}
        </ul>
        <nav className="phax-www__footer" aria-label="phax.run">
          {home.footer.map((link, index) => (
            <Fragment key={link.link}>
              {index === 0 ? null : <span aria-hidden="true"> · </span>}
              <a href={link.link}>{link.text}</a>
            </Fragment>
          ))}
        </nav>
      </div>
    </LiveRunPlayback>
  );
}
