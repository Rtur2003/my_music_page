// One AudioContext for the page: browsers limit how many a tab may open.
let context = null;

// Must first run inside a click or key press (autoplay policy).
export function sharedContext() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;
  context ??= new AudioContext();
  if (context.state !== 'running') context.resume().catch(() => {});
  return context;
}
