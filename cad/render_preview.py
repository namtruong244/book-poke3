# -*- coding: utf-8 -*-
"""Render ảnh xem trước bản lắp ráp (không cần GUI). Chạy: FreeCADCmd cad/render_preview.py"""
import os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection
import FreeCAD as App

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, "out")
doc = App.openDocument(os.path.join(out, "pokeframe_assembly.FCStd"))

colors = {"FrameFront": "#2b2b2b", "FrameBack": "#5a5a5a", "Device": "#8c8c99",
          "Screen": "#ecebe4", "Stand": "#b08a5a"}


def tris(obj):
    s = obj.Shape.copy()
    s.Placement = obj.Placement
    pts, faces = s.tessellate(0.3)
    p = np.array([[v.x, v.y, v.z] for v in pts])
    return p[np.array(faces)]


views = [("front", 15, -90), ("iso", 20, -55), ("back", 20, 120)]
fig = plt.figure(figsize=(15, 6))
for i, (name, el, az) in enumerate(views):
    ax = fig.add_subplot(1, 3, i + 1, projection="3d")
    for o in doc.Objects:
        if o.Name in colors:
            t = tris(o)
            ax.add_collection3d(Poly3DCollection(t, facecolors=colors[o.Name], edgecolors=colors[o.Name], linewidths=0,
                                                 alpha=1.0, shade=True))
    ax.set_xlim(-30, 130); ax.set_ylim(-60, 100); ax.set_zlim(0, 190)
    ax.set_box_aspect((160, 160, 190))
    ax.view_init(elev=el, azim=az)
    ax.set_axis_off()
    ax.set_title(name)
plt.tight_layout()
p = os.path.join(out, "preview.png")
plt.savefig(p, dpi=110)
print("saved", p)
