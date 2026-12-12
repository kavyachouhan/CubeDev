import { BookOpen, CheckCircle2, Library, Play, Target } from "lucide-react";
import { ButtonLink, CalloutCard } from "@/components/ui";
import { practiceHref } from "@/lib/algorithms/practice-url";
import type { Recommendation, RecommendationKind } from "@/lib/algorithms/recommend";

const LIBRARY = "/cube-lab/algorithm-trainer/library";

const ACTIONS: Record<
  RecommendationKind,
  { href: string; label: string; Icon: typeof Play; tone: "primary" | "success" | "warning" }
> = {
  due: { href: practiceHref({ mode: "due" }), label: "Start review", Icon: Play, tone: "primary" },
  learn: { href: practiceHref({ mode: "learn" }), label: "Start learning", Icon: BookOpen, tone: "primary" },
  weak: { href: practiceHref({ mode: "weak" }), label: "Practise weak ones", Icon: Target, tone: "warning" },
  "choose-focus": { href: LIBRARY, label: "Open library", Icon: Library, tone: "primary" },
  done: { href: LIBRARY, label: "Browse library", Icon: CheckCircle2, tone: "success" },
};

/** The one next step, and why. */
export default function RecommendationCard({
  recommendation,
}: {
  recommendation: Recommendation;
}) {
  const { href, label, Icon, tone } = ACTIONS[recommendation.kind];
  return (
    <CalloutCard
      rootProps={{ "data-tour": "recommendation" }}
      tone={tone}
      icon={<Icon aria-hidden />}
      title={recommendation.title}
      description={
        recommendation.minutes > 0
          ? `${recommendation.reason} About ${recommendation.minutes} min.`
          : recommendation.reason
      }
      action={
        <ButtonLink
          href={href}
          size={recommendation.kind === "done" ? "md" : "lg"}
          variant={recommendation.kind === "done" ? "secondary" : "primary"}
          className="w-full sm:w-auto"
        >
          {label}
        </ButtonLink>
      }
    />
  );
}
