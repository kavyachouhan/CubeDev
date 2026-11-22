/**
 * True when a key event targets a text-entry control, so global timer keys
 * and shortcuts must stay out of the way (the manual timer's time input, a
 * solve note, a select).
 */
export function isTypingTarget(e: Pick<Event, "target">): boolean {
  const target = e.target;
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}
