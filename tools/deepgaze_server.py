"""Serve the local DeepGaze analysis endpoint for Chromatic Echo."""

import base64
import io
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
from PIL import Image

from deepgaze_analysis import WORK_SIZE, load_model, make_heatmap, predict_density, prepare_image, separated_peaks


ADDRESS = ("127.0.0.1", 8765)
MAX_BYTES = 2 * 1024 * 1024


class GazeHandler(BaseHTTPRequestHandler):
    def response(self, status, payload=None):
        body = json.dumps(payload).encode("utf-8") if payload is not None else b""
        self.send_response(status)
        if self.headers.get("Origin") == "null":
            self.send_header("Access-Control-Allow-Origin", "null")
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        if self.path != "/gaze":
            self.response(404)
            return False
        if self.headers.get("Host") != "127.0.0.1:8765" or self.headers.get("Origin") not in (None, "null"):
            self.response(403)
            return False
        return True

    def do_OPTIONS(self):
        if self.allowed():
            self.response(204)

    def do_POST(self):
        if not self.allowed():
            return
        length = self.headers.get("Content-Length", "")
        if not length.isdecimal() or not 0 < int(length) <= MAX_BYTES:
            self.response(413, {"error": "The image is too large."})
            return
        if self.headers.get_content_type() != "image/png":
            self.response(415, {"error": "Use a PNG image."})
            return
        self.connection.settimeout(10)
        try:
            with Image.open(io.BytesIO(self.rfile.read(int(length))), formats=["PNG"]) as source:
                if max(source.size) > WORK_SIZE:
                    raise ValueError("The analysis image must fit within 640 pixels.")
                image = prepare_image(source)
        except (OSError, ValueError, Image.DecompressionBombError) as error:
            self.response(422, {"error": str(error)})
            return

        density, _ = predict_density(self.server.model, image)
        heatmap = io.BytesIO()
        make_heatmap(image, density).save(heatmap, format="PNG")
        peaks = separated_peaks(density * np.asarray(image.getchannel("A")) / 255)
        self.response(200, {"map": base64.b64encode(heatmap.getvalue()).decode("ascii"), "peaks": peaks})


if __name__ == "__main__":
    with HTTPServer(ADDRESS, GazeHandler) as server:
        server.model = load_model()
        print("DeepGaze ready at http://127.0.0.1:8765/gaze", flush=True)
        server.serve_forever()
