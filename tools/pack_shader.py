"""Package the GLSL source for browsers opening index.html via file://."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = (root / "vector.glsl").read_text(encoding="utf-8")
(root / "vector-source.generated.js").write_text(
    "// Generated from vector.glsl by tools/pack_shader.py. Do not edit.\n"
    + "const vectorShaderSource = " + json.dumps(source) + ";\n",
    encoding="utf-8",
)

base = (root / "flow-classic-base.glsl").read_text(encoding="utf-8")
with (root / "vector-source.generated.js").open("a", encoding="utf-8") as output:
    output.write("const equationShaderSource = " + json.dumps(base) + ";\n")
    output.write("const deepShaderSource = " + json.dumps((root / "deep.glsl").read_text(encoding="utf-8")) + ";\n")
