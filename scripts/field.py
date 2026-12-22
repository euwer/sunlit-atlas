"""Build the ocean distance and shaded relief lookup from an elevation grid."""
import sys
import numpy as np
from scipy import ndimage as nd
from PIL import Image

data = np.load(sys.argv[1])
x, y, z = (data[key] for key in ("x", "y", "z"))
u, v = np.meshgrid(np.linspace(-100, 100, 1800), np.linspace(55, -55, 990))
indices = [(v-y[0])/(y[1]-y[0]), (u-x[0])/(x[1]-x[0])]
z = nd.map_coordinates(z.astype(float), indices, cval=-3., order=1)
d = nd.distance_transform_edt(z<=0)/9
shelf = np.sqrt(np.minimum(d/16,1))
elevation = np.maximum(0,z)
ao = np.zeros_like(d)
for sigma, strength in [(2, 1.),(6, .65),(18,.36),(36,.15)]:
    ao += strength*(nd.gaussian_filter(elevation,sigma)-elevation)
shade=np.maximum(0,ao)
# Shadows cast southeast. Smooth half-shadow in the lee of peaks.
for step in range(1,51,2):
    obstruction=np.roll(elevation,(step//2,step),(0,1))-elevation-step/9*.78
    shade=np.maximum(shade,obstruction)
light=1-.61*nd.gaussian_filter(np.clip(shade*1.65,0,1),1.25)
if '--survey' in sys.argv:
    # The city material reads shelf distance and a low-frequency shadow
    # coefficient only. Quantizing the latter keeps the PNG inexpensive.
    channels=np.stack([shelf,np.round(light*12)/12,np.zeros_like(light)],axis=-1)
else:
    channels=np.stack([shelf,light,np.clip(elevation/10,0,1)],axis=-1)
Image.fromarray(np.round(255*channels).astype('uint8')).save(sys.argv[2],optimize=True)
