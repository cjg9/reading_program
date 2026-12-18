/**
 * One shared Web Audio context for single-word playback. A word is played as an exact
 * slice of the decoded recording, so it starts and stops on the sample instead of when
 * the next animation frame notices the media element has moved past the word.
 */
type ContextClass = typeof AudioContext;
let shared: AudioContext | null = null;
const contextClass = (): ContextClass | undefined =>
  typeof window === "undefined" ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: ContextClass }).webkitAudioContext;

export function wordAudioContext(): AudioContext | null {
  const Context = contextClass();
  if (!Context) return null;
  try { shared ??= new Context(); } catch { return null; }
  return shared;
}
/** Call from the click itself: browsers only let a page start audio during a user gesture. */
export function unlockWordAudio() {
  const context = wordAudioContext();
  if (context?.state === "suspended") void context.resume().catch(() => undefined);
}
