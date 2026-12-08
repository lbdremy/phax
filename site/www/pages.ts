// phax.run's page map: every page the marketing site renders. Its texts come
// from the positioning store (site/build/positioning.ts), which checks them;
// site/build/www.ts renders this map, and `pnpm site:build` builds it beside
// docs.phax.run.
import { PERSON_PITCH, TITLE } from "../build/positioning.js";
import type { WwwPageMap } from "../build/www.js";
import docsPageMap from "../pages.js";

/** The line under the home's heading. */
const TAGLINE = "The golden path, just facts.";

const pageMap: WwwPageMap = {
  repository: docsPageMap.repository,
  pages: [
    {
      route: "/",
      title: TITLE,
      description: PERSON_PITCH,
      hero: { name: TITLE, text: TAGLINE, tagline: PERSON_PITCH },
      body: "",
    },
  ],
};

export default pageMap;
