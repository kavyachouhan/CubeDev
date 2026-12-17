/*
 * Help Center articles about the Algorithm Trainer. Used by the first-time seed
 * (seedFAQ.ts) and by helpMigrations.ts, which updates a live Help Center.
 * When the trainer changes, change the article here and run the update.
 *
 * Articles are shown as plain text: bullets are "•" and line breaks are kept.
 */

export interface HelpArticle {
  title: string;
  slug: string;
  summary: string;
  content: string;
  steps?: Array<{ stepNumber: number; title: string; description: string }>;
  searchTags: string[];
  order: number;
  isFeatured: boolean;
}

const steps = (...items: Array<[title: string, description: string]>) =>
  items.map(([title, description], index) => ({ stepNumber: index + 1, title, description }));

export const ALGORITHM_TRAINER_ARTICLES: HelpArticle[] = [
  {
    title: "How do I start learning algorithms?",
    slug: "start-learning-algorithms",
    summary:
      "Open the Algorithm Trainer and follow the suggestion at the top. It starts you on a few useful cases and schedules the reviews for you.",
    content:
      "The Algorithm Trainer opens on Today, which always suggests one next step: review what's due, learn something new, or fix the ones you keep missing. If you're new, it starts with the PLL starter cases. You can choose a different set in the Library at any time.\n\nKeep a cube in your hands while you practise. Doing the moves is what makes them stick.",
    steps: steps(
      [
        "Open the Algorithm Trainer",
        "Click Algorithm Trainer in the Cube Lab sidebar. You'll land on Today.",
      ],
      [
        "Choose what to learn",
        "To learn something other than the suggestion, open Library, pick a set and click Learn this. That set becomes your focus.",
      ],
      [
        "Start learning",
        "Click Start learning. Each new algorithm is shown with the case, the moves and how to recognise it. Try it slowly on your cube, then click Ready to try it.",
      ],
      [
        "Recall it yourself",
        "You'll see only the case. Do the algorithm from memory, click Show answer, and grade yourself honestly. New algorithms come back a little later in the same session. Last-layer cases are shown at a random angle, as they would be in a solve. When a case needs a turn of the top layer before your algorithm, the answer shows it in brackets, such as (U).",
      ],
      [
        "Come back tomorrow",
        "Today shows what's due. A few minutes a day works better than one long session a week.",
      ],
    ),
    searchTags: ["algorithm", "learn", "start", "beginner", "PLL", "OLL", "F2L", "trainer", "today"],
    order: 0,
    isFeatured: true,
  },
  {
    title: "What algorithm sets are available?",
    slug: "available-algorithm-sets",
    summary:
      "The Library has Beginner, Intermediate and Advanced sets for 3x3 and 2x2, plus any sets you make yourself.",
    content:
      "Open Library in the Algorithm Trainer to see every set by level, with your progress on each.\n\nBeginner\n• PLL, OLL and F2L starter cases: small groups worth knowing before the full sets. They're the same cases, so they count towards the full set too.\n\n3x3\n• F2L: pairing and inserting the first two layers\n• OLL: orienting the last layer\n• PLL: permuting the last layer\n• COLL: solving the last layer corners when the edges are already oriented\n• ZBLL: solving the whole last layer in one algorithm when the edges are already oriented\n\n2x2\n• CLL: solving the last layer when the first layer is solved\n• EG-1: solving both layers at once when two bottom corners next to each other need swapping\n• EG-2: the same when two diagonal bottom corners need swapping\n\nUse the puzzle filter to show one puzzle. On a set's page, cases are grouped by type, and each case has its recommended algorithm. Where there are alternatives, you can switch to the one that suits you.",
    searchTags: [
      "algorithm sets",
      "library",
      "levels",
      "starter cases",
      "PLL",
      "OLL",
      "F2L",
      "COLL",
      "CLL",
      "EG-1",
      "EG-2",
      "ZBLL",
      "2x2",
    ],
    order: 1,
    isFeatured: false,
  },
  {
    title: "How does spaced repetition work?",
    slug: "spaced-repetition",
    summary:
      "Each algorithm comes back just before you're likely to forget it. The better you remember it, the longer the gap.",
    content:
      "The trainer estimates how likely you are to remember each algorithm and schedules a review before that gets too low.\n\nStages\n• New: not started.\n• Learning: recall it twice in the first session, then once on a later day.\n• Reviewing: the gaps between reviews grow each time you remember it.\n• Mastered: you've remembered it several times in a row over long gaps.\n\nMastered algorithms still come back now and then, up to about three months apart, because your hands forget even when you still recognise the case.\n\nGrades\n• Again: you forgot it. It returns in the same session and goes back to Learning.\n• Hard: you got there, but slowly. The next gap is short.\n• Good: you remembered it. The gap grows normally.\n• Easy: it was instant. The gap grows more.\n\nEach button shows when you'd see the algorithm next. If you press the wrong one, click Undo last answer.\n\nPractising something before it's due won't push its next review further away. Only forgetting it changes the schedule, so you can practise as much as you like.",
    searchTags: [
      "spaced repetition",
      "review",
      "schedule",
      "again",
      "hard",
      "good",
      "easy",
      "grades",
      "stages",
      "mastered",
      "undo",
    ],
    order: 2,
    isFeatured: false,
  },
  {
    title: "Which practice mode should I use?",
    slug: "algorithm-practice-modes",
    summary:
      "Follow the suggestion on Today. The other modes are for fixing weak cases, revising a whole set or working on speed.",
    content:
      "From Today\n• Due for Review: algorithms scheduled for today, with the ones you're most likely to forget first. Do this before anything else.\n• Learn New: the next algorithms from your focus set.\n• Weak Algorithms: ones you've missed recently or forgotten more than once, and ones you remember but take much longer to recognise than the rest of their set. Missed ones leave the list after three clean recalls.\n\nFrom a set's page\n• Revise all: every algorithm you've started in that set. Useful before a competition.\n• Practise: tick the cases you want, or a whole group, then click Practise in the bar that appears.\n\nFrom a case's page\n• Speed drill: timed repetitions of one algorithm, with your best and average. It trains execution and doesn't change your review schedule. It's available once you've started learning the case.\n\nOn a keyboard, press Space to show the answer and 1 to 4 to grade it.",
    searchTags: [
      "practice modes",
      "due",
      "learn new",
      "weak algorithms",
      "revision",
      "custom practice",
      "speed drill",
      "keyboard",
    ],
    order: 3,
    isFeatured: false,
  },
  {
    title: "What if I already know some algorithms?",
    slug: "already-know-algorithms",
    summary:
      "Mark them as known, one at a time or a whole set at once. You can undo it.",
    content:
      "Algorithms you mark as known skip Learning and go straight to review. The trainer checks them after about a week. If you mark many at once, the checks are spread over several days so they don't all arrive together.\n\nChanged your mind? Click Undo in the message that appears. Later, open the case, click the three dots and choose Undo already known. Everything goes back to how it was. Once you've reviewed the algorithm, use Reset progress in the same menu to start it again from New.",
    steps: steps(
      ["Open the set", "Go to Library in the Algorithm Trainer and choose the set."],
      [
        "Tick what you know",
        "Tick the cases you know, or tick a group's heading to select the whole group.",
      ],
      [
        "Mark them",
        "Choose Already know in the bar at the bottom. On a phone, tap the three dots first. For a single case, you can also use the Already know button on its page.",
      ],
    ),
    searchTags: ["already know", "known", "skip", "undo", "reset", "mark", "progress"],
    order: 4,
    isFeatured: false,
  },
  {
    title: "How do I set my own pace?",
    slug: "algorithm-daily-limits",
    summary:
      "Choose how many new algorithms and reviews you want each day, and which set new ones come from.",
    content:
      "Daily limits\nOn Today, click Daily limits next to Practice. You start with 3 new algorithms and 30 reviews a day. Every new algorithm adds reviews over the following weeks, so raise the new limit slowly.\n\nIf more reviews are due than your limit, the ones you're most likely to forget come first and the rest wait. You can always choose to review them anyway.\n\nWhy Learn New can pause\nIf more reviews are waiting than your daily limit, new algorithms pause until you've caught up. This stops the pile from growing.\n\nFocus\nNew algorithms come from one set at a time, your focus. Within it, starter cases come first, then the most common and easiest ones. To change it, click Change under Learning focus on Today, then choose Learn this on any set, including your own.",
    searchTags: ["daily limit", "pace", "focus", "paused", "backlog", "new per day", "reviews per day"],
    order: 5,
    isFeatured: false,
  },
  {
    title: "How do I create, import, export or share an algorithm set?",
    slug: "custom-algorithm-sets",
    summary:
      "Make your own sets in the Library, bring algorithms in from a file or list, and share a set with a link.",
    content:
      "Your sets can mix library cases with algorithms you write yourself. Both are scheduled the same way. A library case keeps one progress, whichever sets it's in.\n\nImport\nIn Library, click Import, then paste or upload any of these:\n• A text list, one algorithm per line, such as Sune: R U R' U R U2 R'\n• A spreadsheet saved as CSV, with columns such as name, notation and notes\n• JSON, or a set exported from CubeDev\n\nYou'll see what was found, and why any line can't be used, before anything is saved. Algorithms that match a library case are linked to it, so they keep your progress. To import timer solves instead, use Data Management in Settings.\n\nExport\nOpen any set and click Export. Choose the CubeDev file to import it again later, or CSV for a spreadsheet.\n\nShare\nOn your set's page, click Edit, turn on Public and save. A Share button appears. Anyone with the link can view the set and save their own copy. They never see your progress.",
    steps: steps(
      ["Create a set", "In the Algorithm Trainer, open Library and click New set."],
      [
        "Add algorithms",
        "Click Add algorithms, then choose From the library or Write your own. You can also tick cases on any set's page and choose Add to set.",
      ],
      ["Learn it", "Click Learn this set to make it your focus, or Practise all to run through it."],
    ),
    searchTags: [
      "custom set",
      "import",
      "export",
      "share",
      "public",
      "CSV",
      "JSON",
      "spreadsheet",
      "copy",
      "own algorithms",
    ],
    order: 6,
    isFeatured: false,
  },
  {
    title: "What do the numbers on the Progress page mean?",
    slug: "mastery-due-reviews-heatmap",
    summary:
      "Progress shows how well you remember, what's slipping, what's coming up and how regularly you practise.",
    content:
      "• Learned: algorithms you've started.\n• Mastered: algorithms you've remembered several times in a row over long gaps. If you forget one, it leaves this count until you win it back.\n• Recall, 30 days: how often you remembered an algorithm when it was due. The trainer aims for 90%. If yours is well below that, learn fewer new ones for a while.\n• Streak: days in a row with any algorithm practice. Today doesn't break it until the day is over.\n• Weakest algorithms: the ones you keep missing or are slow to recognise, and why each is listed. Recognition is timed from when the case appears to when you show the answer, and judged once an algorithm has five timed recalls. If you've forgotten one many times, a different algorithm for the same case may suit you better.\n• Upcoming reviews: how many are due on each of the next 14 days.\n• Learned and mastered: how both have grown over 12 weeks.\n• Practice Activity: your answers on each day. Hover over or tap a square for details.",
    searchTags: [
      "progress",
      "mastered",
      "recall",
      "due reviews",
      "streak",
      "heatmap",
      "activity",
      "weakest",
      "forecast",
      "statistics",
    ],
    order: 7,
    isFeatured: false,
  },
];

/** Belongs to Getting Started; kept here because the trainer's Help button moved. */
export const FEATURE_TOURS_ARTICLE: HelpArticle = {
  title: "How do I restart feature tours and walkthrough guides?",
  slug: "restart-feature-tours",
  summary:
    "Use the Help or Guide buttons inside feature pages to reopen walkthroughs whenever you need a refresher.",
  content:
    "CubeDev walkthroughs can always be revisited. After you finish one, its page shows a Help or Guide button so you can replay it anytime.",
  steps: steps(
    [
      "Open the Feature Page",
      "Go to Coach, Competitions, Challenge Rooms, or Algorithm Trainer from the Cube Lab sidebar.",
    ],
    [
      "Find the Help Button",
      "Look for a Help or Guide button near the bottom-right corner. In the Algorithm Trainer on a phone, scroll to the end of Today and tap How this works.",
    ],
    [
      "Replay the Walkthrough",
      "Click the button to restart the walkthrough and go step-by-step through key actions again.",
    ],
  ),
  searchTags: ["tour", "walkthrough", "guide", "help", "onboarding", "restart"],
  order: 4,
  isFeatured: false,
};
