"""Run the upstream DeepGaze I fixation model on local images."""

import argparse
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from deepgaze_pytorch import DeepGazeI
from PIL import Image, ImageOps


IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
WORK_SIZE = 640


def prepare_image(source):
    image = ImageOps.exif_transpose(source).convert("RGBA")
    image.thumbnail((WORK_SIZE, WORK_SIZE), Image.Resampling.LANCZOS)
    if min(image.size) < 128:
        raise ValueError("Short side must be at least 128 pixels at analysis scale.")
    return image


def separated_peaks(density):
    height, width = density.shape
    ys, xs = np.ogrid[:height, :width]
    remaining = density.copy()
    radius = 0.15 * min(width, height)
    peaks = []
    for _ in range(3):
        y, x = np.unravel_index(remaining.argmax(), remaining.shape)
        if remaining[y, x] <= 0:
            break
        peaks.append([round((x + 0.5) / width, 4), round((y + 0.5) / height, 4)])
        remaining[(xs - x) ** 2 + (ys - y) ** 2 < radius ** 2] = 0
    return peaks


def predict_density(model, image):
    width, height = image.size
    background = Image.new("RGBA", image.size, "#808080")
    rgb = Image.alpha_composite(background, image).convert("RGB")
    image_tensor = torch.from_numpy(np.array(rgb, dtype=np.float32)).permute(2, 0, 1)[None]
    # Uniform log density: no extra center preference is supplied to the model.
    center_bias = torch.full((1, height, width), -math.log(width * height))
    start = time.perf_counter()
    with torch.inference_mode():
        density = model(image_tensor, center_bias).exp()[0].numpy()
    elapsed_ms = round(1000 * (time.perf_counter() - start))
    if density.shape != (height, width) or not np.isfinite(density).all():
        raise ValueError("Invalid DeepGaze density.")
    mass = float(density.sum(dtype=np.float64))
    if not math.isclose(mass, 1, abs_tol=1e-4):
        raise ValueError(f"DeepGaze density sums to {mass}, not 1.")
    return density, elapsed_ms


def make_heatmap(image, density):
    opacity = density / density.max() * (180 / 255) * np.asarray(image.getchannel("A"))
    alpha = Image.fromarray(np.rint(opacity).astype(np.uint8))
    heat = Image.new("RGBA", image.size, "#ffae38")
    heat.putalpha(alpha)
    return heat


def load_model():
    torch.set_num_threads(4)
    model = DeepGazeI(pretrained=True)
    model.eval()
    return model


def analyze(model, path, output):
    with Image.open(path) as source:
        image = prepare_image(source)
    density, elapsed_ms = predict_density(model, image)
    background = Image.alpha_composite(Image.new("RGBA", image.size, "#808080"), image)
    Image.alpha_composite(background, make_heatmap(image, density)).convert("RGB").save(
        output / f"{path.name}.gaze.png"
    )
    return {
        "image": path.name,
        "work_size": list(image.size),
        "fixation_peaks": separated_peaks(density),
        "inference_ms": elapsed_ms,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="One image or a directory of images")
    parser.add_argument("output", type=Path, help="Directory for PNG overlays and results.json")
    args = parser.parse_args()

    paths = sorted(args.input.iterdir()) if args.input.is_dir() else [args.input]
    images = [path for path in paths if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES]
    if not images:
        parser.error("No supported images found.")

    args.output.mkdir(parents=True, exist_ok=True)
    model = load_model()
    results = []
    for path in images:
        result = analyze(model, path, args.output)
        results.append(result)
        print(f"{path.name}: {result['inference_ms']} ms", flush=True)
    (args.output / "results.json").write_text(
        json.dumps({
            "model": "DeepGaze I (upstream PyTorch implementation)",
            "center_bias": "uniform",
            "coordinate_system": "normalized x,y from top left",
            "results": results,
        }, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
