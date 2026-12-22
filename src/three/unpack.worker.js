// The plain JavaScript decoder: the usual one is WebAssembly, which the page's CSP blocks.
import { MeshoptDecoder } from '../../node_modules/meshoptimizer/meshopt_decoder_reference.js';

addEventListener('message', ({ data: { id, count, stride, source, mode, filter } }) => {
  const target = new Uint8Array(count * stride);
  MeshoptDecoder.decodeGltfBuffer(target, count, stride, source, mode, filter);
  postMessage({ id, target }, [target.buffer]);
});
