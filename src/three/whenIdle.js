// Runs `start` once the page has loaded and the main thread is free. Returns a cancel function.
// Visitors who asked their browser to save data keep the light version of the page.
export function whenIdle(start) {
  if (navigator.connection?.saveData) return () => {};
  let handle = 0;
  const idle = 'requestIdleCallback' in window;
  const queue = () => {
    handle = idle ? window.requestIdleCallback(start, { timeout: 2500 }) : window.setTimeout(start, 400);
  };
  if (document.readyState === 'complete') queue();
  else window.addEventListener('load', queue, { once: true });
  return () => {
    window.removeEventListener('load', queue);
    if (idle) window.cancelIdleCallback(handle);
    else window.clearTimeout(handle);
  };
}

let supported;
// Asked before anything heavy is downloaded.
export function supports3D() {
  if (supported === undefined) {
    const context = document.createElement('canvas').getContext('webgl2');
    supported = Boolean(context);
    context?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return supported;
}
