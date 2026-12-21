"""Regenerate the original Bellwater geometry in Blender's background mode."""
from pathlib import Path
import runpy

import bpy
import numpy as np


def main():
    if not bpy.app.background:
        raise RuntimeError("Run from the command line in a fresh background session")
    root = Path(__file__).resolve().parents[1]
    output = root / "build"
    output.mkdir(exist_ok=True)
    for name in ("terrain", "port"):
        for obj in list(bpy.data.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        data = runpy.run_path(str(root / "sample" / "models" / (name + ".py")))
        bpy.ops.object.select_all(action="SELECT")
        bpy.ops.export_scene.gltf(
            filepath=str(output / (name + ".glb")),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_animations=False,
            export_all_vertex_colors=True,
        )
        if name == "terrain":
            np.savez(output / "grid.npz", x=data["terrain_x"],
                     y=data["terrain_y"], z=data["terrain_z"])


main()
