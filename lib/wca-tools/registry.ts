/**
 * The WCA Tools registry: the single source of tool metadata. The landing
 * page, the /wca-tools/[tool] route and its metadata, the sitemap and every
 * methodology card read from here. Adding a tool:
 *
 *  1. Add an entry below.
 *  2. Put its calculation in lib/wca-tools/<tool>.ts, with tests.
 *  3. Add components/wca-tools/tools/<Tool>.tsx.
 *  4. Map the slug in components/wca-tools/tool-components.tsx.
 *
 * Pure data: no React, so server code and tests can import it.
 */

/** Icon names resolved to lucide icons in components/wca-tools/tool-icons.ts. */
export type ToolIconName =
  | "trophy"
  | "sigma"
  | "calculator"
  | "users"
  | "cake"
  | "flame";

export interface ToolSource {
  label: string;
  url: string;
}

export interface ToolDefinition {
  slug: string;
  title: string;
  /** One short sentence for the page header and meta description. */
  description: string;
  /** Three to six words for the hub card. */
  tagline: string;
  icon: ToolIconName;
  /** Where the data comes from, shown on the methodology card. */
  dataSources: string[];
  /** Pure calculation: usable offline. Every other tool looks data up. */
  worksOffline?: boolean;
  methodology: {
    summary: string;
    steps: string[];
    sources: ToolSource[];
  };
}

const WCA_REGULATIONS: ToolSource = {
  label: "WCA Regulations, article 9 (Events, formats and results)",
  url: "https://www.worldcubeassociation.org/regulations/",
};
const WCA_EXPORT: ToolSource = {
  label: "WCA results export: value encoding",
  url: "https://www.worldcubeassociation.org/export/results",
};
const CUBINGAPP: ToolSource = {
  label: "cubingapp (open-source reference implementation)",
  url: "https://github.com/spencerchubb/cubingapp",
};
const KINCHRANKS: ToolSource = {
  label: "KinchRanks by kinch2002 (Speedsolving.com)",
  url: "https://www.speedsolving.com/threads/all-round-rankings-kinchranks.53353/",
};
const UNOFFICIAL_API: ToolSource = {
  label: "Unofficial WCA REST API (built daily from the WCA export)",
  url: "https://github.com/robiningelbrecht/wca-rest-api",
};

const OFFICIAL_API = "Official WCA API: personal records and ranks";

export const TOOLS: readonly ToolDefinition[] = [
  {
    slug: "average-calculator",
    title: "Average & Target Calculator",
    description: "Know your average and what you need on the last attempt.",
    tagline: "Averages, BPA/WPA and targets",
    icon: "calculator",
    dataSources: ["Nothing leaves your device: calculated in the browser"],
    worksOffline: true,
    methodology: {
      summary:
        "Results follow WCA Regulation 9f exactly, including truncation, rounding and DNF rules.",
      steps: [
        "Attempts under 10 minutes are truncated to hundredths; attempts of 10 minutes or more are truncated to whole seconds (9f1, 9f2).",
        "Average of 5: the best and worst attempts are removed and the other three are averaged. One DNF or DNS may count as the worst attempt; two or more make the average DNF (9f8, 9f9).",
        "Mean of 3: all three attempts are averaged; any DNF or DNS makes the mean DNF (9f10, 9f11).",
        "Averages and means under 10 minutes are rounded to the nearest hundredth, and those over 10 minutes to the nearest second, with halves rounded up (9f1, 9f2).",
        "Fewest Moves means are shown to two decimals, the same as the WCA results export (100 × the mean, rounded).",
        "The target time for the last attempt is found by running the same rounding rules over every possible value, so it is exact.",
        "Cutoff: you continue only if one of your first attempts is strictly faster than the cutoff, shown as “< X” on the WCA website.",
      ],
      sources: [WCA_REGULATIONS, WCA_EXPORT],
    },
  },
  {
    slug: "kinch",
    title: "Kinch Rank",
    description: "Score all-round ability against world, continental or national records.",
    tagline: "All-round score from 0 to 100",
    icon: "trophy",
    dataSources: [OFFICIAL_API, "Official WCA API: world, continental and national records"],
    methodology: {
      summary:
        "Each event scores 100 × record ÷ personal record. The Kinch score is the mean over every current official event, and events without a result score 0.",
      steps: [
        "Most events use the average only. An event with no average scores 0.",
        "3x3 Blindfolded, 4x4 Blindfolded, 5x5 Blindfolded and Fewest Moves use whichever scores higher: the single or the average.",
        "Multi-Blind compares points plus the proportion of the hour left (1 − time ÷ 60 minutes) with the record's value. An unknown time counts as zero.",
        "The record is the best result in the chosen scope: world, the competitor's continent, or their country.",
        "Event scores are capped at 100. The overall score is the mean of all event scores, rounded to two decimals for display.",
        "The event set is today's official events, so a newly official event (FTO from 2 January 2027) is included from that date.",
      ],
      sources: [KINCHRANKS, CUBINGAPP, WCA_EXPORT],
    },
  },
  {
    slug: "sum-of-ranks",
    title: "Sum of Ranks",
    description: "Add up a competitor's ranks across every official event.",
    tagline: "Total of ranks across events",
    icon: "sigma",
    dataSources: [OFFICIAL_API, "Unofficial WCA REST API: number of people ranked per event"],
    methodology: {
      summary:
        "The sum of the competitor's rank in every official event ranked by the chosen type. An unranked event adds the number of people ranked in it, in the same scope.",
      steps: [
        "Single uses every official event. Average leaves out Multi-Blind, which has no average ranking.",
        "Ranks come live from the official WCA API.",
        "The penalty for an unranked event is the number of people ranked in it, from the unofficial WCA REST API. That dataset is rebuilt daily from the official WCA export, so counts can lag by up to a day.",
        "If a penalty can't be loaded, the tool shows the partial sum and lists the missing events instead of a total.",
      ],
      sources: [CUBINGAPP, UNOFFICIAL_API],
    },
  },
  {
    slug: "compare",
    title: "Competitor Comparison",
    description: "Compare up to four competitors event by event.",
    tagline: "Head to head, up to four",
    icon: "users",
    dataSources: [OFFICIAL_API, "Official WCA API: world records (for Kinch)"],
    methodology: {
      summary:
        "Personal records are compared event by event. Lower values are better in every event, including the Multi-Blind encoding.",
      steps: [
        "Each event shows every competitor's single or average and their rank in the chosen scope. For continent and country, that is each competitor's own continent or country.",
        "The best result in each event is highlighted. Equal results share the lead.",
        "Event wins count the events a competitor leads outright, where at least two competitors have a result.",
        "Kinch scores use world records and the method described on the Kinch Rank tool.",
      ],
      sources: [WCA_EXPORT, KINCHRANKS],
    },
  },
  {
    slug: "wca-birthday",
    title: "WCA Birthday",
    description: "A competitor's first competition and next WCA birthday.",
    tagline: "First competition and WCA age",
    icon: "cake",
    dataSources: ["Official WCA API: the competitor's competitions and their dates"],
    methodology: {
      summary:
        "Your WCA birthday is the start date of your first WCA competition. WCA age counts whole years since then by calendar date.",
      steps: [
        "The first competition is the one with the earliest start date among the competitor's competitions.",
        "WCA age goes up on the anniversary of that date, not on 1 January.",
        "A first competition on 29 February has its anniversary on 28 February in non-leap years.",
        "Today's date comes from your device's time zone.",
      ],
      sources: [
        {
          label: "WCA API: a person's competitions",
          url: "https://www.worldcubeassociation.org/api/v0/persons/2009ZEMD01/competitions",
        },
      ],
    },
  },
  {
    slug: "record-streak",
    title: "Record Streak",
    description: "Consecutive competitions with a personal record set or tied.",
    tagline: "Competitions in a row with PRs",
    icon: "flame",
    dataSources: [
      "Official WCA API: the competitor's results",
      "Official WCA API: competition dates",
    ],
    methodology: {
      summary:
        "A competition continues the streak if the competitor set or tied a personal record in at least one event, as a single or an average.",
      steps: [
        "Competitions are ordered by start date, then end date.",
        "A result counts when it is equal to or better than the competitor's best before that competition. A first successful result in an event counts.",
        "DNF and DNS results never count.",
        "The current streak ends at the latest competition. The longest streak is the longest run in the competitor's history.",
      ],
      sources: [CUBINGAPP],
    },
  },
];

const BY_SLUG = new Map(TOOLS.map((tool) => [tool.slug, tool]));

export function getTool(slug: string): ToolDefinition | undefined {
  return BY_SLUG.get(slug);
}

export function toolHref(slug: string): string {
  return `/wca-tools/${slug}`;
}
