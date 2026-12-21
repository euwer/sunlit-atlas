# SPDX-License-Identifier: AGPL-3.0-only
"""The Bellwater Isles. Run in an empty Blender scene. Coordinates are east, north, up."""
import numpy as np
import bpy

terrain_x = np.linspace(-100, 100, 721)
terrain_y = np.linspace(-55, 55, 397)
x, y = np.meshgrid(terrain_x, terrain_y)
rng = np.random.default_rng(2781)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def noise(u, v):
    # Each call samples a fresh, reproducible lattice.
    lattice = rng.uniform(-1, 1, (256, 256))
    i = np.floor(u).astype(int)
    j = np.floor(v).astype(int)
    a, b = smooth(u - i), smooth(v - j)
    s = lattice[j % 256, i % 256] * (1-a) + lattice[j % 256, (i+1) % 256] * a
    t = lattice[(j+1) % 256, i % 256] * (1-a) + lattice[(j+1) % 256, (i+1) % 256] * a
    return s * (1-b) + t * b


def folds(u, v, count):
    h = 0
    for level in range(count):
        h += .54**level * noise(u, v)
        u, v = 1.65*u + 1.2*v, -1.2*u + 1.65*v
    return h


# Warp land and mountain chains at different wavelengths. Narrow submerged
# shelves leave room for barrier islands and runs of skerries along the coast.
u = x + 5.2 * folds(x/12, y/12, 5)
v = y + 4.5 * folds(x/11, y/11, 5)
grain = folds(x/3.2, y/3.2, 4)
shelf = np.full_like(x, -25)


def island(cx, cy, a, b, degrees):
    global shelf
    t = np.radians(degrees)
    e, n = u-cx, v-cy
    radius = np.hypot((e*np.cos(t)+n*np.sin(t))/a, (n*np.cos(t)-e*np.sin(t))/b)
    shelf = np.maximum(shelf, (1-radius)*min(a, b))


for shape in [
    (-51, 15, 30, 13, 38), (-60, 3, 10, 15, 28), (-41, 12, 15, 11, 7),
    (-38, 28, 16, 10, 55), (-73, 26, 6, 3, 38), (-70, -18, 12, 6, -55),
    (-45, -8, 8, 4, -10), (-26, 38, 7, 3, 15), (-19, 30, 4, 3, 0),
    (-6, 2, 21, 15, -12), (-17, -8, 15, 9, 48), (-7, 16, 9, 11, -11),
    (9, 6, 16, 10, -33), (17, -5, 12, 6, -60), (21, 19, 9, 4, 43),
    (-38, -26, 14, 6, -22), (-19, -36, 8, 4, -18), (3, -33, 17, 8, 16),
    (44, -15, 16, 10, 59), (51, 1, 20, 13, 73), (56, 20, 22, 10, 29),
    (74, 10, 8, 3, 22), (42, 34, 7, 3.5, 8), (65, -16, 5, 3, -10),
    (50, -33, 10, 4, -23), (28, -33, 5, 2, -15), (78, -2, 4, 2, 5),
]:
    island(*shape)

shelf += 1.12*grain + .22*noise(x*2, y*2)
# Shape the fishing port and the natural breakwater to its east.
shelf = np.minimum(shelf, np.hypot(x+9, y+15.2) - 5 + .32*grain)
shelf = np.maximum(shelf, 3.5 - np.hypot(x+10, y+7.5))

spine = np.zeros_like(x)
for ax, ay, bx, by, breadth, height in [
    (-62, 4, -38, 28, 9, 4.4), (-49, 18, -36, 11, 6, 3.6),
    (-41, 25, -36, 38, 4, 3.7), (-72, -14, -67, -23, 4, 2.4),
    (-16, -5, -6, 14, 7, 3.2), (-4, 9, 13, 3, 6.5, 2.5),
    (-40, -26, -32, -28, 4, 1.5), (-1, -33, 12, -30, 6, 1.7),
    (43, -19, 51, 3, 7, 2.8), (57, 11, 62, 23, 8, 3.5),
    (47, 21, 60, 18, 5, 2.7), (38, 34, 44, 34, 4, 1.9),
]:
    dx, dy = bx-ax, by-ay
    a, b = .45*u + .55*x - ax, .45*v + .55*y - ay
    t = np.clip((a*dx + b*dy)/(dx**2 + dy**2), 0, 1)
    d = np.hypot(a-t*dx, b-t*dy) / breadth
    spine = np.maximum(spine, height * np.exp(-2*d*d))

crags = abs(folds(u/5, v/5, 4))
crest = (.41 + .56*np.exp(-2*crags) + .21*grain)
land = smooth(shelf/4)
terrain_z = np.maximum(-3, np.minimum(shelf, 0)*.20) + np.clip(shelf, 0, 1)*.14
terrain_z += land * (.32 + .21*grain + .19*noise(u/6, v/6) + spine*crest)
terrain_z = np.where(shelf > 0, np.maximum(.01, terrain_z), terrain_z)
terrain_z -= .39 * np.maximum(terrain_z - 2.4, 0)

# Work in sRGB palette values, then convert to linear RGB for Blender.
def paint(rgb, color, weight):
    f = np.clip(weight, 0, 1)[..., None]
    return np.array(rgb)*(1-f) + np.array(color)*f


slope = np.hypot(*np.gradient(terrain_z, terrain_y, terrain_x))
woods = folds(u/6, v/6, 4)
rgb = paint([58, 112, 80], [161, 181, 94], .46 + .6*woods + .25*grain)
rgb = paint(rgb, [64, 112, 105], smooth((-x+y-39)/18)*(.72+.34*grain))
rgb = paint(rgb, [201, 121, 55], smooth((x-30)/21)*(.6 + .42*woods))
rgb = paint(rgb, [229, 174, 90], smooth((-v-19)/13)*(.85 + .26*grain))
stone = paint([88, 100, 102], [181, 158, 133], .47 + .56*grain)
rgb = paint(rgb, stone, smooth(np.maximum(slope-.13, terrain_z-1.08)))
ice = smooth((terrain_z - 2.8 + np.clip((y-x)/75, -.4, 1.15) - .3*grain)*1.6)
rgb = paint(rgb, [239, 247, 246], ice)
rgb = paint(rgb, [232, 204, 148], 1-smooth(shelf*.93))
rgb = np.clip(rgb*(1 + grain[..., None]*.085), 0, 255)/255
rgba = np.dstack((np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4),
                  np.ones_like(x)))

# Drop all cells fully below sea level. Split along the flatter diagonal.
indices = np.arange(x.size).reshape(x.shape)
wet = terrain_z > 0
cells = wet[:-1, :-1] | wet[1:, :-1] | wet[1:, 1:] | wet[:-1, 1:]
a = indices[:-1, :-1][cells]
b, c, d = a+1, a+x.shape[1]+1, a+x.shape[1]
h = terrain_z.ravel()
swap = abs(h[a]-h[c]) > abs(h[b]-h[d])
a, b, c, d = [np.where(swap, j, i) for i, j in [(a, b), (b, c), (c, d), (d, a)]]
faces = np.vstack((np.stack((a,b,c), axis=1), np.stack((a,c,d), axis=1)))
keep, remap = np.unique(faces.ravel(), return_inverse=True)
vertices = np.stack((x.ravel(), y.ravel(), h), axis=1)[keep]
assert len(faces) < 200000

if globals().get('BUILD_TERRAIN', True):
    mesh = bpy.data.meshes.new("Bellwater relief")
    mesh.from_pydata(vertices.tolist(), [], remap.reshape(-1, 3).tolist())
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    attr = mesh.color_attributes.new(name="COLOR_0", type='FLOAT_COLOR', domain='POINT')
    attr.data.foreach_set("color", rgba.reshape(-1, 4)[keep].astype('f').ravel())
    material = bpy.data.materials.new("Island palette")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    palette = nodes.new("ShaderNodeVertexColor")
    palette.layer_name = attr.name
    material.node_tree.links.new(palette.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    mesh.materials.append(material)
    mesh.update()
    relief = bpy.data.objects.new("The Bellwater Isles", mesh)
    bpy.context.scene.collection.objects.link(relief)
    relief.select_set(True)
    bpy.context.view_layer.objects.active = relief
