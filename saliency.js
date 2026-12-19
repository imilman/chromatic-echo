// U²-NetP ONNX export: https://huggingface.co/Heliosoph/u2net-onnx
const saliencySize = 320;
// The pinned export names the first (fused d0) output numerically.
const saliencyOutput = '1959';
let saliencySession;

function loadSaliencySession() {
  if (!saliencySession) {
    saliencySession = (async () => {
      const runtime = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
      const ort = await import(runtime + 'ort.wasm.min.mjs');
      ort.env.wasm.wasmPaths = runtime;
      // Also support opening index.html directly, without cross-origin isolation.
      ort.env.wasm.numThreads = 1;
      const model = 'https://huggingface.co/Heliosoph/u2net-onnx/resolve/7fc34deee10329bc039c10a73b98090d0c6f5c59/u2netp.onnx';
      const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      if (session.inputNames.length !== 1 || session.outputNames[0] !== saliencyOutput) {
        await session.release();
        throw new Error('Unexpected U²-NetP input or output names.');
      }
      return { ort, session };
    })().catch(error => {
      saliencySession = null;
      throw error;
    });
  }
  return saliencySession;
}

async function createSaliencyMap(image, isCurrent) {
  const { ort, session } = await loadSaliencySession();
  if (!isCurrent()) return null;

  const size = saliencySize;
  const scale = size / Math.max(image.naturalWidth, image.naturalHeight);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const x = Math.floor((size - width) / 2), y = Math.floor((size - height) / 2);
  const input = document.createElement('canvas');
  input.width = input.height = size;
  const context = input.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, x, y, width, height);
  const original = context.getImageData(x, y, width, height).data;
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#808080';
  context.fillRect(0, 0, size, size);

  const pixels = context.getImageData(0, 0, size, size).data;
  const plane = size * size;
  const values = new Float32Array(3 * plane);
  const mean = [.485, .456, .406], deviation = [.229, .224, .225];
  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < plane; i++) {
      values[channel * plane + i] = (pixels[i * 4 + channel] / 255 - mean[channel]) / deviation[channel];
    }
  }

  const tensor = new ort.Tensor('float32', values, [1, 3, size, size]);
  const outputs = await session.run({ [session.inputNames[0]]: tensor }, [saliencyOutput]);
  const d0 = outputs[saliencyOutput];
  if (d0.dims.join(',') !== `1,1,${size},${size}`) throw new Error('Unexpected saliency map dimensions.');
  if (!isCurrent()) return null;

  const map = new ImageData(width, height);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const value = d0.data[(row + y) * size + column + x];
      const offset = (row * width + column) * 4;
      map.data[offset] = 52;
      map.data[offset + 1] = 224;
      map.data[offset + 2] = 214;
      map.data[offset + 3] = Math.min(1, Math.max(0, value)) * .72 * original[offset + 3];
    }
  }
  return map;
}
