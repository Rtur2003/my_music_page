// A meshopt decoder for GLTFLoader that works in a worker, so unpacking a model never
// holds up the page.
export function createUnpacker() {
  const worker = new Worker(new URL('./unpack.worker.js', import.meta.url), { type: 'module' });
  const jobs = new Map();
  let count = 0;
  worker.onmessage = ({ data: { id, target } }) => {
    jobs.get(id).resolve(target);
    jobs.delete(id);
  };
  worker.onerror = (event) => {
    for (const { reject } of jobs.values()) reject(new Error(event.message || 'unpacking failed'));
    jobs.clear();
  };
  return {
    supported: true,
    decodeGltfBufferAsync: (items, stride, source, mode, filter) => new Promise((resolve, reject) => {
      const id = count++;
      jobs.set(id, { resolve, reject });
      const own = source.slice();
      worker.postMessage({ id, count: items, stride, source: own, mode, filter }, [own.buffer]);
    }),
    close: () => worker.terminate(),
  };
}
