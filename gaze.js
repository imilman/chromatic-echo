async function createGazeMap(image, isCurrent) {
  const canvas = document.createElement('canvas');
  const shortSide = Math.min(image.naturalWidth, image.naturalHeight);
  const longSide = Math.max(image.naturalWidth, image.naturalHeight);
  if (shortSide < longSide / 5) {
    throw new RangeError('Predicted attention is not available for images wider or taller than 5:1.');
  }
  const scale = Math.min(640 / longSide, Math.max(1, 128 / shortSide));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('The app could not prepare the image.');
  if (!isCurrent()) return null;
  const response = await fetch('http://127.0.0.1:8765/gaze', {
    method: 'POST',
    body: png,
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error(`DeepGaze returned HTTP ${response.status}.`);
  const { map, peaks } = await response.json();
  if (!isCurrent()) return null;
  const overlay = new Image();
  overlay.src = `data:image/png;base64,${map}`;
  await overlay.decode();
  if (overlay.width !== canvas.width || overlay.height !== canvas.height) {
    throw new Error('Unexpected DeepGaze map dimensions.');
  }
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(overlay, 0, 0);
  const evidence = context.getImageData(0, 0, canvas.width, canvas.height);
  return { display: evidence, evidence, peaks };
}
