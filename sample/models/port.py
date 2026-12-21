# SPDX-License-Identifier: AGPL-3.0-only
"""Port Serein, Bellwater Isles. Run in an empty Blender scene at metre scale."""
import bpy
import numpy as np

rng = np.random.default_rng(128)
rand = rng.uniform
choose = rng.choice
vertices, faces, colors = [], [], []
ink, timber, plank = '273a46', '684238', 'b88054'
chalk, cream, red, brass = 'ffefce', 'ffda92', 'cf4731', 'e39c45'
tile, jade, teal = 'a53b2b', '3b897e', '205566'
stone, sand, wall = '78675e', 'd4af7d', 'a78770'
moss, pine = '7d9849', '226451'


def linear(code):
    c = np.array(list(bytes.fromhex(code))) / 255
    return np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)


def shape(color, points, polygons):
    start = len(vertices)
    vertices.extend(points)
    colors.extend([linear(color)] * len(points))
    for poly in polygons:
        faces.append(tuple(start + i for i in poly))


def loft(color, lower, upper):
    n = len(lower)
    polys = [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    shape(color, lower + upper, [tuple(reversed(range(n))), tuple(range(n, 2*n))] + polys)


def box(color, x, y, z, w, d, h):
    # z is always the height of the foot.
    points = [(x+i*w/2, y+j*d/2) for i, j in [(-1,-1), (1,-1), (1,1), (-1,1)]]
    loft(color, [(a,b,z) for a,b in points], [(a,b,z+h) for a,b in points])


def ring(x, y, z, radius, sides=12, depth=1, phase=0):
    return [(x+radius*np.cos(t), y+radius*depth*np.sin(t), z)
            for t in np.arange(sides)*np.pi*2/sides + phase]


def pillar(color, x, y, z, r, h, top=None, sides=10, depth=1, phase=0):
    loft(color, ring(x,y,z,r,sides,depth,phase),
         ring(x,y,z+h,r if top is None else top,sides,depth,phase))


def beam(color, start, end, size):
    a, b = np.array(start), np.array(end)
    d = (b-a)/np.linalg.norm(b-a)
    u = np.cross(d, [0,0,1] if abs(d[2]) < .99 else [1,0,0])
    u *= size/(2*np.linalg.norm(u))
    v = np.cross(d, u)
    offsets = [-u-v, u-v, u+v, -u+v]
    loft(color, [a+p for p in offsets], [b+p for p in offsets])


def outcrop(x, y, z, r, color=None):
    slope = rand(.42, .89)
    pillar(color or choose(['5d5552','78645c','917462','655b57','a18468']),
           x,y,-2.3,r,z+2.3,r*slope,6,rand(.72,1.14),rand(0,1))


def cypress(x, y, z, height):
    pillar(timber, x,y,z,.22,height*.35,sides=5)
    pillar(pine, x,y,z+height*.14,height*.083,height*.31,height*.155,6)
    pillar(choose([pine,'336d43','417843']), x,y,z+height*.40,
           height*.16,height*.60,.10,6)


# Quiet sea, with pale submerged shoals around the two headlands.
side = 64
for j,y in enumerate(np.linspace(-69.96,69.96,side)):
    for i,x in enumerate(np.linspace(-89.96,89.96,side)):
        a = x + rand(-.72,.72) * (0 < i < side-1)
        b = y + rand(-.48,.48) * (0 < j < side-1)
        coast = min(np.hypot(max(abs(a)-36,0), max(abs(b-9)-18,0)),
                    np.hypot(a-36, b+13)-11, np.hypot(a+42, b+5)-8)
        f = np.exp(-max(0,coast)*.063)
        vertices.append((a,b,-1.62+rand(-.04,.04)))
        colors.append((linear('13445b')*(1-f) + linear('30979a')*f)*rand(.91,1.09))
        p = j*side+i
        if i and j:
            faces.extend([(p-side-1,p-side,p), (p-side-1,p,p-1)])

for _ in range(430):
    x,y = rand(-80,80), rand(-57,39)
    z = -1.565
    w, d = rand(.3,2.4), rand(.03,.16)
    shape(choose(['83d9cd','499999','87d7cc','daebe0','388d92']),
          [(x-w,y,z),(x,y-d,z),(x+w,y,z),(x-.3,y+d,z)], [(0,1,2,3)])

# A continuous quay with two ascending streets. The stairs share their
# centreline with the gap between the houses.
box(stone, -3,8,-2.2,76,36,2.05)
box(sand, -3,8,-.15,76,36,.15)
for i in range(38):
    box(choose([wall, stone, '927869']),-40+2*i,-10.07,-1.64,1.97,.58,1.59)
    box('e5c494',-40+2*i,-10.12,-.07,1.98,.8,.23)
for level in (1,2):
    y,z = 11*level-6, 4*level
    box(wall, -3,(26+y)/2,z-4,73,26-y,3.8)
    box(sand, -3,(26+y)/2,z-.2,73.4,26-y+.2,.2)
    for i in range(16):
        box('e5c494', -9,y-5.45+i*.35,z-4,4.7,.35,(i+1)*.25)
    for x in (-11.55,-6.45):
        beam(wall, (x,y-5.6,z-3.62), (x,y,z+.38), .45)

for x in np.arange(-42,39,3):
    outcrop(x,26+rand(0,2.5),rand(8,12),rand(4,7))
for y in np.arange(-8,26,2.1):
    for direction in [-1,1]:
        outcrop(-3+direction*38+rand(-1,1),y, max(1,2+y*.36)+rand(-1,2.8),rand(3.2,5.6))
for _ in range(85):
    x = choose([-43,38])+rand(-6,6)
    y = rand(-23,32)
    outcrop(x, y, rand(-1.5,1.3), rand(.7,3.6))
for i in range(28):
    x = rand(-40,33)
    cypress(x,24.7,8,rand(6,14))
for x,y,z in [(-38,-6,0),(-38,3,0),(26,-2,0),(29,2,0),
              (-37,8,4),(24,13,4),(-5,17,8),(21,20,8)]:
    cypress(x,y,z,rand(6,10))

# Gables, raised tile edges, chimneys, window shutters and shop awnings.
def house(x, y, z, w, d, floors, facade, roof, shop=False):
    height = floors*3.25
    eave = z+height
    peak = eave+w*.38
    front = y-d/2
    box(facade,x,y,z,w,d,height)
    box(wall,x,y,z,w+.14,d+.14,.37)
    # A triangular prism whose exposed faces point out to the water and inland.
    shape(facade, [(x+i,y+j*d/2,h) for j in [-1,1]
                   for i,h in [(-w/2,eave),(w/2,eave),(0,peak)]],
          [(0,1,2),(5,4,3),(1,4,5,2),(0,2,5,3)])
    for sign in (-1,1):
        a = (x+sign*(w/2+.44), y, eave-.22)
        b = (x,y,peak+.08)
        face = [(a[0],y-d/2-.38,a[2]), (b[0],y-d/2-.38,b[2]),
                (b[0],y+d/2+.38,b[2]),(a[0],y+d/2+.38,a[2])]
        if sign == 1:
            face.reverse()
        loft(roof, face, [(i,j,k+.30) for i,j,k in face])
        beam(timber, (a[0],a[1]-d/2-.4,a[2]), (x,y-d/2-.4,peak), .20)
        box(timber, a[0],y,a[2]-.1,.21,d+.9,.3)
        for floor in range(floors):
            box(teal,x+sign*w/2,y,z+floor*3.25+1.05,.11,1.35,1.65)
            box(cream,x+sign*(w/2+.06),y,z+floor*3.25+1.10,.10,.9,1.4)
    box(roof,x,y,peak+.33,.38,d+1,.25)
    box(facade, x+w*.27,y+d*.22,peak-w*.28,.83,.94,w*.28+1.45)
    box(roof, x+w*.27,y+d*.22,peak+1.3,1.10,1.18,.32)
    box(timber,x,front-.05,z,1.65,.23,2.45)
    box(cream,x,front-.19,z+1.68,1.03,.10,.48)
    box(ink,x,front-.08,eave+.10,.85,.14,.95)
    shutters = choose([teal, jade, red, '64414a'])
    for floor in range(floors):
        h = z+floor*3.25
        if floor:
            box(chalk,x,y,h-.05,w+.18,d+.18,.18)
            box(ink,x,y+d/2,h+.85,1.25,.14,1.75)
        for a in [x-w*.28, x+w*.28]:
            box(ink,a,front-.055,h+.90,1.2,.18,1.7)
            box(choose([cream,'f9b251','76a9a4']),a,front-.17,h+1,.85,.08,1.46)
            box(timber,a,front-.24,h+1.88,1.1,.07,.095)
            box(chalk,a,front-.17,h+.76,1.74,.44,.17)
            for side in (-1,1):
                box(shutters,a+side*.79,front-.12,h+.95,.41,.13,1.61)
    if shop:
        for i in range(9):
            box(chalk if i%2 else shutters,x+w*(i-4)/9,front-1, z+2.79,w/9,2.3,.19)
            box(chalk if i%2 else shutters,x+w*(i-4)/9,front-2.1,z+2.48,w/9,.2,.39)
        for dx in [-w*.46,w*.46]:
            box(timber,x+dx,front-2,z,.17,.17,2.84)


for row, street in enumerate([
    [(-32,2),(-23,3),(-16,2),(-2,2),(7,3),(16,2)],
    [(-31,3),(-21,2),(-2,3),(8,2),(18,3),(28,2)],
    [(-32,2),(-23,3),(-15,2),(2,2),(12,3),(28,2)]
]):
    for i,(x, floors) in enumerate(street):
        house(x, row*11+.5+rand(-.48,.48),row*4,rand(5.8,6.6),rand(5.6,6.6),floors,
              [chalk,'e18b60','f2bd61','efe0bf','8bb2a0','e9946a'][(i+2*row)%6],
              choose([tile, 'b85136','80332b',teal]),row == 0 and i in (0,2,3,5))

# The lookout bell hangs in a square open belfry above the second terrace.
box(cream,-9,21,8,4.6,4.6,13)
box(wall,-9,21,20.7,5.35,5.35,.56)
for x in [-11,-7]:
    for y in [19,23]:
        box(chalk,x,y,21.2,.52,.52,3.7)
pillar(brass,-9,21,21.7,1.20,2,.48)
box(timber,-9,21,24.72,5.36,5.36,.45)
pillar(teal,-9,21,25,4.13,5.8,.15,4,phase=np.pi/4)
pillar(brass,-9,21,30.7,.24,.89,.1)

# South-east headland and beacon. Bands share the same tapered silhouette.
lx, ly = 36,-13
pillar(stone,lx,ly,-2.5,12.5,8.65,9.2,13)
pillar(moss,lx,ly,6.15,9.2,.4,9.08,13)
for i in range(28):
    t = i*np.pi/14
    outcrop(lx+11*np.cos(t),ly+11*np.sin(t),rand(.3,6.4),rand(2,4.7))
for i in range(22):
    box(wall, 27,-1-.46*i,0,3.7,.47,(i+1)*6.55/22)
pillar(wall,lx,ly,6.55,5.7,1.15,5.2,20)
for i in range(5):
    pillar(chalk if i%2 == 0 else red,lx,ly,7.7+4.4*i,4.8-.4*i,4.4,4.4-.4*i,24)
    if i:
        box(ink,lx,ly-4.67+.4*i,8.7+4.4*i,.95,.32,1.80)
        box(cream,lx,ly-4.86+.4*i,8.88+4.4*i,.6,.10,1.40)
box(timber,lx,ly-4.76,7.7,1.85,.29,3.14)
pillar(ink,lx,ly,29.7,3,1.18,4,24)
pillar(teal,lx,ly,30.88,4.13,.42,4.13,24)
pillar('ffbd3c',lx,ly,31.30,2.29,3.95,2.29,12)
rail = ring(lx,ly,32.6,3.95,16)
for i,p in enumerate(rail):
    beam(ink,p,rail[i-1],.13)
    pillar(ink,p[0],p[1],31.28,.074,1.34,sides=5)
for a,b,_ in ring(lx,ly,0,2.3,12):
    pillar(ink,a,b,31.30,.12,4,sides=5)
pillar(ink,lx,ly,35.25,2.98,.35,2.87,18)
pillar(teal,lx,ly,35.60,2.88,2.86,.33,18)
pillar(brass,lx,ly,38.46,.25,1.45,.12,8)

# Plank wharves, mooring posts, crates and coopered fish barrels.
for x, length in [(-28,15),(-5,21),(14,12)]:
    for i in range(length):
        box(choose([plank,'b47648','c5905d']),x,-10.65-i,-.47,3.95,.97,.37)
    for i in range(0,length,3):
        for dx in [-1.83,1.83]:
            pillar(timber,x+dx,-11-i,-2,.25,2.45,sides=7)
            pillar(cream,x+dx,-11-i,.34,.26,.12,sides=7)
for x,y in [(-35,-8),(-25,-6),(-16,-8),(-2,-8),(9,-5),(17,-8),(-5,-28),(-28,-20)]:
    z = -.1 if y < -10 else 0
    for i in range(2):
        pillar(plank,x+i*1.25,y,z,.55,1.3,sides=8)
        for dz in [.23,1.02]:
            pillar(ink,x+i*1.25,y,z+dz,.57,.12,sides=8)
    box(timber,x,y+1.5,z,1.48,1.48,1.48)
    beam(plank,(x-.7,y+.72,z+.1),(x+.7,y+.72,z+1.39),.16)

# Hulls have a narrow stern and a raised prow. Both faces of each sail
# are visible when the viewer walks around the harbour.
def boat(x,y,scale,angle,color,sail):
    def local(a,b,h):
        return (x+scale*(a*np.cos(angle)-b*np.sin(angle)),
                y+scale*(b*np.cos(angle)+a*np.sin(angle)), -1.65+h*scale)
    plan = [(-3,-.89),(0,-1.17),(2.6,-.89),(4,0),(2.6,.89),(0,1.17),(-3,.89)]
    def deck(mult,z):
        return [local(a*mult,b*mult,z) for a,b in plan]
    loft(color,deck(.71,-.26),deck(1,1.02))
    loft(chalk,deck(1,1.02),deck(1.02,1.22))
    loft(timber,deck(.92,1.22),deck(.91,1.27))
    for a in [-2,0,2]:
        beam(plank,local(a,-.88,1.33),local(a,.88,1.33),.2)
    if sail:
        beam(timber,local(.57,0,1.26),local(.57,0,9.1),.18)
        for sign, length, tint in [(-1,3.4,chalk),(1,2.65,cream)]:
            a = local(.57,0,8.56)
            b = local(.57,0,2.01)
            c = local(.57+length*sign,.14,2.36)
            d = local(.57+length*sign*.42,.63,4.3)
            shape(tint,[a,b,c,d],[(0,1,3),(1,2,3),(2,0,3),(3,1,0),(3,2,1),(3,0,2)])
        shape(red,[local(.57,0,9.1),local(.57,0,8.43),local(-1.33,0,8.84)],
              [(0,1,2),(2,1,0)])


for vessel in [
    (-32.4,-18,1,1.44,red,False), (-23,-19,1.19,1.62,teal,True),
    (-10,-24,1.14,1.39,red,True), (-.8,-18,.92,1.48,jade,False),
    (9,-17,.94,1.80,tile,True), (18.2,-16,1.13,1.34,teal,False),
    (16,-34,1.48,-.41,red,True), (-39,-32,1.13,.25,teal,True),
]:
    boat(*vessel)

# A string of signal flags crosses each end of the market.
for x in (-35,0):
    for dx in (0,17):
        pillar(timber,x+dx,-7.3,0,.105,5.2,sides=6)
    for i in range(12):
        def knot(t):
            return x+17*t,-7.3,5.15-4.1*t*(1-t)
        a,b = knot(i/12),knot((i+1)/12)
        beam(timber,a,b,.059)
        shape([red,chalk,brass,jade][i%4],[a,b,(a[0]+.73,-7.08,a[2]-.95)],
              [(0,1,2),(2,1,0)])

triangles = sum(len(f)-2 for f in faces)
assert triangles < 50000, triangles
mesh = bpy.data.meshes.new("Port Serein")
mesh.from_pydata(np.asarray(vertices).tolist(), [], faces)
attr = mesh.color_attributes.new(name="COLOR_0", type='FLOAT_COLOR', domain='POINT')
attr.data.foreach_set("color", np.column_stack((colors,np.ones(len(colors)))).astype('f').ravel())
material = bpy.data.materials.new("Painted harbour")
material.use_nodes = True
nodes = material.node_tree.nodes
palette = nodes.new("ShaderNodeVertexColor")
palette.layer_name = attr.name
material.node_tree.links.new(palette.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
mesh.materials.append(material)
mesh.update()
port = bpy.data.objects.new("Port Serein",mesh)
bpy.context.scene.collection.objects.link(port)
port.select_set(True)
bpy.context.view_layer.objects.active = port
