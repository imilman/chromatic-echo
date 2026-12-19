function armatureGeometry(width, height) {
  const corners = [[0, 0], [width, 0], [0, height], [width, height]];
  const diagonals = [[[0, 0], [width, height]], [[0, height], [width, 0]]];
  const lines = diagonals.map(([a, b]) => [a, b]);
  const eyes = [];
  for (const [corner, diagonal] of [[corners[0], diagonals[1]], [corners[1], diagonals[0]], [corners[2], diagonals[0]], [corners[3], diagonals[1]]]) {
    const [a, b] = diagonal, dx = b[0] - a[0], dy = b[1] - a[1];
    const t = ((corner[0] - a[0]) * dx + (corner[1] - a[1]) * dy) / (dx * dx + dy * dy);
    const eye = [a[0] + t * dx, a[1] + t * dy];
    if (!eyes.some(point => Math.hypot(point[0] - eye[0], point[1] - eye[1]) < 1e-7)) eyes.push(eye);
    const vx = eye[0] - corner[0], vy = eye[1] - corner[1];
    const extent = Math.min(vx > 0 ? (width - corner[0]) / vx : vx < 0 ? -corner[0] / vx : Infinity,
      vy > 0 ? (height - corner[1]) / vy : vy < 0 ? -corner[1] / vy : Infinity);
    const end = [corner[0] + extent * vx, corner[1] + extent * vy];
    if (!lines.some(([start, finish]) =>
      Math.hypot(start[0] - end[0], start[1] - end[1]) < 1e-7 &&
      Math.hypot(finish[0] - corner[0], finish[1] - corner[1]) < 1e-7)) lines.push([corner, end]);
  }
  return {lines, eyes};
}
