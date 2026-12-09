/** The one preview sentence. Home, Snap, the result screen, the done screen and the resolved screen all use it. */
export const PREVIEW_SENTENCE = "This is a preview. Real bills are not read and nothing is sent to a hospital yet.";

/** The quiet notice. `children` overrides the sentence where a page needs its own wording. */
export function DemoNotice({ children = PREVIEW_SENTENCE }: { children?: string }) {
  return <p className="text-sm text-muted">{children}</p>;
}
