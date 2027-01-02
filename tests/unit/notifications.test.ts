import { describe, expect, it } from "vitest";
import {
  cleanContent,
  validateContent,
  validateScheduledAt,
} from "@/lib/notifications/broadcast-validation";
import {
  algorithmsDue,
  composeMessage,
  goalProgress,
  practiceReminder,
  streakAlert,
  weeklySummary,
} from "@/lib/notifications/content";
import {
  dayIn,
  dayKeyAt,
  isValidTimeZone,
  nextSlot,
  parseTime,
  reminderExpiry,
  weekdayOf,
  zonedTime,
} from "@/lib/notifications/schedule";
import { isInInbox } from "@/lib/notifications/types";

const utc = (iso: string) => Date.parse(`${iso}Z`);
const iso = (ms: number | undefined) =>
  ms === undefined ? undefined : new Date(ms).toISOString().slice(0, 16);
const HOUR = 3_600_000;

describe("time zones", () => {
  it("accepts real zones and refuses anything else", () => {
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("A".repeat(100))).toBe(false);
  });

  it("parses only valid 24-hour times", () => {
    expect(parseTime("00:00")).toBe(0);
    expect(parseTime("19:30")).toBe(1170);
    for (const bad of ["24:00", "7:00", "19:60", "19", "", "ab:cd"]) {
      expect(parseTime(bad)).toBeNull();
    }
  });

  it("converts local times, including half-hour and quarter-hour offsets", () => {
    expect(iso(zonedTime("2027-01-02", 19 * 60, "Asia/Kolkata"))).toBe("2027-01-02T13:30");
    expect(iso(zonedTime("2027-01-02", 19 * 60, "Asia/Kathmandu"))).toBe("2027-01-02T13:15");
    expect(iso(zonedTime("2027-01-02", 19 * 60, "America/Los_Angeles"))).toBe("2027-01-03T03:00");
    expect(iso(zonedTime("2027-01-02", 0, "Pacific/Kiritimati"))).toBe("2027-01-01T10:00");
  });

  it("moves a time the clocks skip, and uses the first of one that repeats", () => {
    // New York: 2:00-3:00 doesn't exist on 2027-03-14; 1:00-2:00 repeats on 2027-11-07.
    expect(iso(zonedTime("2027-03-14", 150, "America/New_York"))).toBe("2027-03-14T07:30");
    expect(iso(zonedTime("2027-11-07", 90, "America/New_York"))).toBe("2027-11-07T05:30");
  });

  it("keeps the local time across a clock change", () => {
    expect(iso(zonedTime("2027-03-13", 19 * 60, "America/New_York"))).toBe("2027-03-14T00:00");
    expect(iso(zonedTime("2027-03-14", 19 * 60, "America/New_York"))).toBe("2027-03-14T23:00");
  });

  it("knows the local date and its length", () => {
    expect(dayKeyAt(utc("2027-01-02T20:00"), "Asia/Kolkata")).toBe("2027-01-03");
    expect(dayKeyAt(utc("2027-01-02T20:00"), "America/New_York")).toBe("2027-01-02");
    expect(weekdayOf("2027-01-03")).toBe(0);
    const springForward = dayIn(utc("2027-03-14T12:00"), "America/New_York");
    expect(springForward.end - springForward.start).toBe(23 * HOUR);
  });
});

describe("nextSlot", () => {
  const base = { time: "19:00", timeZone: "Asia/Kolkata", daily: true, streak: true };

  it("is the user's time today, or tomorrow once it has passed", () => {
    expect(nextSlot(base, utc("2027-01-02T10:00"))).toEqual({
      at: utc("2027-01-02T13:30"),
      slot: "daily",
    });
    expect(iso(nextSlot(base, utc("2027-01-02T13:30"))?.at)).toBe("2027-01-03T13:30");
  });

  it("adds an evening streak slot only for people with an earlier time", () => {
    const morning = { ...base, time: "08:00" };
    const evening = nextSlot(morning, utc("2027-01-02T04:00"));
    expect(evening?.slot).toBe("streak");
    expect(iso(evening?.at)).toBe("2027-01-02T14:30");
    expect(nextSlot(base, utc("2027-01-02T14:00"))?.slot).toBe("daily");
  });

  it("leaves out what is switched off", () => {
    expect(nextSlot({ ...base, daily: false, streak: false }, 0)).toBeNull();
    const onlyStreak = { ...base, time: "08:00", daily: false };
    expect(nextSlot(onlyStreak, utc("2027-01-02T00:00"))?.slot).toBe("streak");
    // An evening time carries the streak alert even without the rest.
    expect(nextSlot({ ...base, daily: false }, utc("2027-01-02T00:00"))?.slot).toBe("daily");
  });

  it("never returns more than two slots in a day", () => {
    let at = utc("2027-01-02T00:00");
    const end = at + 30 * 24 * HOUR;
    const perDay = new Map<string, number>();
    while (true) {
      const next = nextSlot({ ...base, time: "16:45" }, at);
      if (!next || next.at > end) break;
      expect(next.at - at).toBeGreaterThan(0);
      const key = dayKeyAt(next.at, base.timeZone);
      perDay.set(key, (perDay.get(key) ?? 0) + 1);
      at = next.at;
    }
    expect(Math.max(...perDay.values())).toBe(2);
  });

  it("stops being worth delivering the same evening", () => {
    const at = utc("2027-01-02T13:30");
    const day = dayIn(at, "Asia/Kolkata");
    expect(reminderExpiry(at, day) - at).toBe(4 * HOUR);
    const late = day.end - 60_000;
    expect(reminderExpiry(late, day) - late).toBe(HOUR / 2);
  });
});

describe("composeMessage", () => {
  it("says nothing when nothing applies", () => {
    expect(composeMessage([])).toBeNull();
  });

  it("joins practice and due algorithms, and opens the reviews", () => {
    const message = composeMessage([algorithmsDue(12), practiceReminder(true)]);
    expect(message?.title).toBe("Time to practice");
    expect(message?.body).toBe("Today's session is waiting. 12 algorithms are due for review.");
    expect(message?.url).toContain("/algorithm-trainer/practice");
  });

  it("uses the singular for one algorithm", () => {
    expect(composeMessage([algorithmsDue(1)])?.title).toBe("1 algorithm due for review");
  });

  it("drops the practice reminder when the streak alert already asks for it", () => {
    const message = composeMessage([practiceReminder(true), streakAlert(5)]);
    expect(message?.kind).toBe("streak_alert");
    expect(message?.body).not.toContain("session is waiting");
  });

  it("leads with the week and keeps the message short", () => {
    const message = composeMessage([
      algorithmsDue(3),
      practiceReminder(false),
      goalProgress(40, "sub 20"),
      weeklySummary({
        practiceHours: 2.5,
        solves: 120,
        average: 18_000,
        previousAverage: 19_500,
        stdDev: 4_000,
        slowsAfterTen: true,
      }),
    ]);
    expect(message?.kind).toBe("weekly_summary");
    expect(message?.body).toContain("dropped from 19.5s to 18.0s");
    expect(message?.body).toContain("40%");
    expect(message?.body).not.toContain("due for review");
    expect(message?.body.length).toBeLessThanOrEqual(300);
  });
});

describe("broadcast validation", () => {
  const good = { title: "New trainer", body: "Try it", url: "/cube-lab/timer" };

  it("accepts a plain announcement, with or without a link", () => {
    expect(validateContent(good)).toEqual({});
    expect(validateContent({ ...good, url: "  " })).toEqual({});
    expect(cleanContent({ title: " a ", body: " b ", url: " " })).toEqual({
      title: "a",
      body: "b",
      url: undefined,
    });
  });

  it("refuses empty or oversized text", () => {
    expect(validateContent({ title: " ", body: "" })).toMatchObject({
      title: expect.any(String),
      body: expect.any(String),
    });
    expect(validateContent({ ...good, title: "a".repeat(101) }).title).toBeDefined();
    expect(validateContent({ ...good, body: "a".repeat(301) }).body).toBeDefined();
    expect(validateContent({ ...good, title: "a\nb" }).title).toBeDefined();
  });

  it("only links inside CubeDev", () => {
    for (const url of ["https://evil.example", "//evil.example", "javascript:alert(1)", "/\\evil", "/a\u0000"]) {
      expect(validateContent({ ...good, url }).url).toBeDefined();
    }
  });

  it("schedules between now and a year from now", () => {
    const now = utc("2027-01-02T00:00");
    expect(validateScheduledAt(now + 60_000, now)).toBeNull();
    expect(validateScheduledAt(now, now)).not.toBeNull();
    expect(validateScheduledAt(Number.NaN, now)).not.toBeNull();
    expect(validateScheduledAt(now + 400 * 24 * HOUR, now)).not.toBeNull();
  });
});

describe("inbox", () => {
  it("drops a reminder after a day and keeps announcements for a month", () => {
    const now = utc("2027-01-10T00:00");
    const day = 24 * HOUR;
    expect(isInInbox("daily_practice_reminder", now - 2 * day, now)).toBe(false);
    expect(isInInbox("weekly_summary", now - 2 * day, now)).toBe(true);
    expect(isInInbox("admin_broadcast", now - 20 * day, now)).toBe(true);
    expect(isInInbox("admin_broadcast", now - 31 * day, now)).toBe(false);
  });
});
