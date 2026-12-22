import * as T from 'three'

// Geographic coordinates are east, north, elevation. One scene unit is a metre.
type Basin = {
  level: number
  divide: number
  spray: ReadonlyArray<readonly [number, number, number]>
}

const vertex = `
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 world,paint,normalW;
void main(){
 vec4 local=vec4(position,1.);
 vec3 n=normal;
 #ifdef USE_INSTANCING
   local=instanceMatrix*local;
   mat3 frame=mat3(instanceMatrix);
   n=frame*(n/vec3(dot(frame[0],frame[0]),dot(frame[1],frame[1]),dot(frame[2],frame[2])));
 #endif
 vec4 worldPosition=modelMatrix*local;
 world=worldPosition.xyz;
 #ifdef USE_COLOR
  paint=color.rgb;
 #else
  paint=vec3(1.);
 #endif
 vec3 transformedNormal=normalMatrix*n;
 normalW=normalize(transformDirectionByInverseViewMatrix(transformedNormal,viewMatrix));
 #include <shadowmap_vertex>
 gl_Position=projectionMatrix*viewMatrix*worldPosition;
}`

// Sample a common tile of dry pigment in world coordinates. Interpolated
// values give broad washes, two finer samples break their edges into strokes.
function pigmentTile() {
  let seed = 277
  const pixels = new Uint8Array(256 * 256)
  for (let i = 0; i < pixels.length; i++) {
    seed = Math.imul(1664525, seed) + 1013904223
    pixels[i] = seed >>> 24
  }
  const tile = new T.DataTexture(pixels, 256, 256, T.RedFormat)
  tile.wrapS = tile.wrapT = T.RepeatWrapping
  tile.magFilter = T.LinearFilter
  tile.minFilter = T.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.needsUpdate = true
  return tile
}

const grain = { value: pigmentTile() }
const sunlight = { value: new T.Vector3(-0.69, 0.85, -0.63) }

const pigment = `
uniform sampler2D grain;
float wash(vec2 uv) {return texture2D(grain,uv/256.).r;}
float brush(vec2 p){
  mat2 twist=mat2(1.81,.94,-.94,1.81);
  float body=wash(p);
  p=twist*p;
  return .57*body+.28*wash(p)+.15*wash(twist*p);
}
`
const skyPaint = `
uniform vec3 sunlight;
// Use the tilt of the entire camera, so the sky and sea always agree when
// framing a horizon. Aerial views look through a much thinner layer of mist.
float birdseye() {
 float tilt=smoothstep(.22,.85,viewMatrix[1].z);
 return smoothstep(102.,480.,cameraPosition.y)*mix(.48,1.,tilt);
}
vec3 skyColor(vec3 ray) {
 float slope=max(0.,ray.y);
 float glow=pow(max(0.,dot(ray,normalize(vec3(sunlight.x*.44,.06,sunlight.z)))),8.);
 vec3 sky=mix(vec3(.78,.917,.982),vec3(.19,.45,.75),smoothstep(.0,.147,slope));
 vec2 p=ray.xz/(slope+.06);
 float veil=brush(p*1.1);
 float headland=brush(ray.xz*12.)*.083+brush(ray.xz*52.)*.021-.028;
 float cliff=1.-smoothstep(headland-.001,headland+.002,ray.y);
 float behind=1.-smoothstep(headland+.012,headland+.017,ray.y);
 sky=mix(sky,vec3(.47,.725,.813),behind*.36);
 sky=mix(sky,vec3(.24,.545,.648),cliff*.41);
 float cloud=smoothstep(.52,.87,brush(p*2.35+veil*.93)+.19*brush(p*6.4))*smoothstep(.002,.1,slope);
 sky=mix(sky,vec3(1.,.945,.799),cloud*.56);
 sky+=vec3(.215,.12,.033)*glow+(veil-.48)*.105;
 return mix(vec3(.61,.812,.924),sky,smoothstep(-.044,.009,ray.y));
}
`

const light =
  pigment +
  skyPaint +
  `
#include <common>
#include <shadowmap_pars_fragment>
uniform bool receiveShadow;
#include <shadowmask_pars_fragment>
varying vec3 world,paint,normalW;
uniform float metal;
`
const masonry =
  light +
  `
uniform vec3 base;
vec3 air(vec3 color,vec3 q,float veil) {
 vec3 line=q-cameraPosition;
 vec3 ray=normalize(line);
 float overhead=birdseye();
 float altitude=max(0.,cameraPosition.y-60.);
 float bank=smoothstep(76.+.28*altitude,222.+1.21*altitude,length(line.xz)+14.*(veil-.5));
 float dust=pow(max(0.,dot(ray,normalize(vec3(sunlight.x,.06,sunlight.z)))),8.);
 float horizon=(1.-smoothstep(.07,.61,abs(ray.y)))*smoothstep(205.,760.,length(line.xz));
 float mist=.605*bank+.28*horizon+.04*exp(-max(0.,q.y)*.105)+.041*dust;
 float weight=.016+mist*(1.-.761*overhead)*(1.-.28*smoothstep(124.,365.,cameraPosition.y));
 vec3 haze=mix(vec3(.402,.624,.724),vec3(.985,.842,.61),dust*.62);
 return mix(color,haze,weight);
}
void main(){
 vec3 N=normalize(normalW);
 vec3 V=normalize(cameraPosition-world);
 vec3 L=normalize(sunlight);
 float key=max(0.,dot(N,L));
 float visibility=getShadowMask();
 // Cross the broad planes of stone with cut, mostly vertical brushwork.
 vec2 surface=vec2(world.x*.91+world.z*.71,world.y+.32*world.z);
 float sweep=brush(surface*vec2(.75,.245));
 vec2 dragged=surface*vec2(4.,.95)+.75*sweep;
 float chips=brush(dragged);
 float cuts=smoothstep(.57,.69,.65*chips+.35*sweep);
 float patina=(sweep-.48)*.32+(chips-.5)*.24+.12*cuts;
 vec3 tint=pow(max(base*paint,vec3(.001)),vec3(.45));
 float gold=smoothstep(.18,.235,metal);
 float rust=smoothstep(.14,.31,tint.r-tint.g);
 float tile=smoothstep(.008,.113,tint.g-tint.r);
 float lantern=smoothstep(.65,.94,tint.r)*smoothstep(.20,.35,tint.r-tint.b)*(1.-gold);
 float high=smoothstep(3.,46.,world.y);
 float rim=pow(1.-clamp(dot(N,V),0.,1.),4.)*visibility;
 float glint=pow(max(0.,dot(N,normalize(L+V))),27.);
 float value=dot(tint,vec3(.29,.57,.14));
 tint=mix(vec3(value),tint,.94);
 tint+=rust*vec3(.041,.02,-.01)+tile*vec3(-.041,.051,.056);
 // Cool shadow light from below, warm bounced light above street level.
 vec3 bounce=mix(vec3(.386,.48,.635),vec3(.51,.566,.66),high)*(.945+.24*N.y);
 vec3 sun=vec3(1.04,.89,.68)*pow(key,.69)*visibility;
 vec3 color=tint*(bounce+sun)*(.93+patina);
 color+=vec3(.031,.029,.063)*(1.-key);
 // On a steep view keep the sunny roof planes warm without clipping them.
 color*=1.-.14*birdseye()*max(0.,N.y);
 color+=vec3(.95,.76,.44)*(rim*.36*key+glint*(.12+metal*.99)*visibility+.29*lantern);
 // Catch reflected sunlight at the edge of raised metal and chip it with age.
 float chased=.36+.43*cuts+.21*smoothstep(.35,.76,sweep);
 color+=gold*vec3(.395,.258,.108)*chased*(.73+.37*high+.5*rim);
 float verdigris=smoothstep(.07,.17,metal)*(1.-gold)*smoothstep(.625,.773,sweep-.1*chips);
 color=mix(color,vec3(.19,.435,.39)*(.65+.4*high),verdigris*.485);
 float clouds=smoothstep(.234,.733,brush(world.xz*.011));
 color*=mix(1.,.656+.28*clouds,birdseye());
 color=mix(color,vec3(.29,.375,.414),birdseye()*.18);
 // The aerated streams have the soft highlight of a wet dielectric.
 #ifdef AERATED
   float thread=brush(vec2(world.x*10.,world.y*.31+world.z*.23));
   color=tint*vec3(.759,.79,.814)+vec3(.014,.028,.052);
   color+=vec3(.89,.962,.95)*(smoothstep(.527,.76,thread)*.265+patina*.62);
 #endif
 gl_FragColor=vec4(air(color,world,sweep),1.);
}`

const water =
  light +
  `
uniform float height, divide, lockWidth,meters;
uniform sampler2D field;
#if SPRING_COUNT > 0
uniform vec4 springs[SPRING_COUNT];
#endif
float spray(vec3 q){
 float s=0.;
 #if SPRING_COUNT > 0
 for(int i=0;i<SPRING_COUNT;i++){
    vec4 origin=springs[i];
    vec3 d=(q-origin.xyz)/vec3(max(1.,origin.w),6.,7.);
    s+=exp(-dot(d,d)*.88);
 }
 #endif
 return min(s,1.);
}

vec3 offshore(vec2 p,float lightness){
 vec2 gust=vec2(brush(p*.0087),brush(p*.0119+12.));
 float cloud=brush(p*.016+gust*1.72);
 float roll=brush(p*.057+gust*3.25);
 float tide=brush(p*.117+gust*5.18);
 vec3 sea=mix(vec3(.067,.103,.155),vec3(.174,.281,.335),cloud);
 sea+=vec3(.07,.106,.145)*(roll-.43)+.049*(tide-.5);
 float cover=smoothstep(.46,.79,cloud+.32*(roll-.5))*smoothstep(.32,.68,gust.x);
 sea+=vec3(.126,.161,.168)*cover;
 return sea*(.76+.24*lightness);
}

void main(){
 vec3 ray=normalize(world-cameraPosition);
 // Project distant offshore brushwork onto one sea datum to meet cleanly
 // across the change in level. Near piers and wakes, keep the exact world UV.
 float coast=smoothstep(lockWidth,lockWidth*1.65,abs(world.x));
 float shift=world.y*coast/max(.088,-ray.y);
 vec2 p=world.xz+ray.xz*shift;
 float d=distance(world,cameraPosition)+shift;
 float overhead=birdseye();
 float h=brush(world.xz*.105);
 float chop=brush(world.xz*vec2(1.61,8.6)+h*2.7);
 float wave=brush(world.xz*vec2(.41,2.1)+h*1.7);
 float surf=spray(world);
 float lightness=getShadowMask();
 float upper=mix(smoothstep(height-.6,height,world.y),
                 smoothstep(-160.,210.,-p.y-divide),coast);
 float facing=pow(1.-clamp(-ray.y,0.,1.),2.);
 float line=smoothstep(.54,.65,wave*.69+chop*.31);
 vec3 deep=mix(vec3(.045,.157,.197),vec3(.147,.407,.46),h);
 vec3 shallow=mix(vec3(.245,.524,.696),vec3(.624,.844,.942),facing+.14*wave);
 vec3 col=mix(deep,shallow,upper);
 col+=vec3(.32,.44,.49)*(.42*(wave-.45)+.25*(chop-.47)+.25*line);
 col*=.52+.48*lightness;
 // Grazing light leaves broken, bright facets in the current. Keep the
 // reflections legible at long range by growing the facets with distance.
 vec2 local=vec2(world.x,world.z+divide);
 float stretch=1./(1.+.006*max(0.,-local.y));
 vec2 ripples=local*vec2(1.36,mix(7.6,2.4,smoothstep(height-.6,height,world.y)))*stretch;
 float flash=wash(ripples+h)+.31*(chop-.5)+.28*(wave-.5);
 flash+=.82*upper*(wash(ripples*vec2(.79,.43)+12.)-.5);
 float glitter=smoothstep(.72+.074*upper,.815+.11*upper,flash);
 glitter*=1.-.62*smoothstep(88.,260.,cameraPosition.y);
 float lane=pow(max(0.,dot(ray.xz/max(length(ray.xz),.001),normalize(vec2(sunlight.x*.30,sunlight.z)))),12.);
 float back=smoothstep(65.,234.,d);
 vec3 ivory=vec3(1.,.945,.794);
 col=mix(col,vec3(.398,.676,.841),back*upper*.875);
 col+=ivory*lane*(.101+.138*upper+.095*wave)*lightness;
 col+=ivory*glitter*(.029+.127*upper+lane*1.15)*(.32+.68*lightness)*(1.-.83*smoothstep(.24,.67,-ray.y));
 col=mix(col,vec3(.768,.874,.829),surf*smoothstep(.296,.70,chop+.16*wave));
 // The same surface recedes into a cool offshore wash from above. Only
 // shallow rays approach the horizon, regardless of the camera's altitude.
 if(overhead>0.){
   vec2 atlasUV=vec2(.5,.5)+world.xz/vec2(200.,-110.)/meters;
   float depth=texture2D(field,atlasUV).r;
   float shoal=exp(-19.*depth*depth)*(.79+.35*h);
   col=mix(col,offshore(p,lightness)+shoal*vec3(.079,.142,.159),overhead);
 }
 float fog=(1.-smoothstep(.058,.49,-ray.y))*smoothstep(258.,652.+cameraPosition.y,d);
 col=mix(col,skyColor(ray),fog);
 // Water stores the ripple in alpha for the reflected scene pass.
 gl_FragColor=vec4(col,mix(.08+.47*wave+.19*chop,1.,fog));
}`

const vapor =
  pigment +
  `
varying vec2 coord;
uniform float seed;
void main(){
 vec2 uv=coord*2.-1.;
 float fade=max(0.,1.-dot(uv,uv));
 float wash1=brush(uv*vec2(2.4,3.8)+seed);
 float curls=brush(uv*vec2(5.,6.)+wash1*2.6);
 float cloud=.61*wash1+.39*curls;
 vec3 mist=mix(vec3(.45,.664,.745),vec3(.91,.957,.879),smoothstep(.235,.724,cloud));
 gl_FragColor=vec4(mist,fade*(.085+.54*smoothstep(.331,.686,cloud)));
}`

function surface(fragmentShader: string, vertexColors = false) {
  return new T.ShaderMaterial({
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.lights), grain, sunlight },
    vertexColors,
    vertexShader: vertex,
    fragmentShader,
    lights: true,
    side: T.DoubleSide,
  })
}

export function paintArchitecture(model: T.Group) {
  model.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    const painted = (material: T.MeshStandardMaterial) => {
      const finish = surface(masonry, mesh.geometry.hasAttribute('color'))
      finish.uniforms.base = { value: material.color ?? new T.Color(0xffffff) }
      finish.uniforms.metal = { value: material.metalness ?? 0 }
      if (material.roughness < 0.55 && material.metalness < 0.05) finish.defines.AERATED = 1
      return finish
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(painted) : painted(mesh.material)
    mesh.castShadow = mesh.receiveShadow = true
  })
}

export function createBasin(settings: Basin, field: T.Texture, meters: number) {
  const group = new T.Group()
  const springs = settings.spray.map(([x, y, r]) => new T.Vector4(x, 0, -y, r))
  const pool = surface(water)
  pool.defines.SPRING_COUNT = springs.length
  pool.uniforms.springs = { value: springs }
  pool.uniforms.field = { value: field }
  pool.uniforms.meters = { value: meters }
  pool.uniforms.height = { value: settings.level }
  pool.uniforms.divide = { value: settings.divide }
  pool.uniforms.lockWidth = {
    value: Math.max(12, ...springs.map((p) => Math.abs(p.x) + p.w)) * 1.28,
  }
  pool.side = T.FrontSide
  const span = 8192
  const surfaceGeometry = new T.PlaneGeometry(span * 2, span)
  for (const high of [false, true]) {
    const plane = new T.Mesh(surfaceGeometry, pool)
    // Underlap the low plane to close the gap outside the retaining wall
    // when it is seen from below. The upper water hides it from above.
    if (!high) plane.scale.y = 2
    plane.rotation.x = -Math.PI / 2
    plane.position.set(0, high ? settings.level : 0, (high ? -span / 2 : 0) - settings.divide)
    // Paint the opaque faces first, then shade only visible water pixels.
    plane.renderOrder = high ? 1 : 2
    plane.receiveShadow = true
    group.add(plane)
  }
  // Project only the camera's rotation. Setting the clip depth to the far
  // plane keeps the sky infinitely distant through a continuous dolly.
  const sky = new T.Mesh(
    new T.SphereGeometry(1, 48, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { grain, sunlight },
      vertexShader: `varying vec3 direction;
        void main(){
          direction=position;
          vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*direction,1.);
          gl_Position=clip.xyww;
        }`,
      fragmentShader:
        pigment +
        skyPaint +
        `varying vec3 direction;
          void main(){gl_FragColor=vec4(skyColor(normalize(direction)),1.);}`,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = 3
  group.add(sky)
  for (const [i, p] of springs.entries()) {
    for (let j = 0; j < 4; j++) {
      const mist = new T.Mesh(
        new T.PlaneGeometry(2.8 * p.w + 5 + j * 3, 11 + j * 1.8),
        new T.ShaderMaterial({
          uniforms: { grain, seed: { value: i * 11 + j * 3.1 } },
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          vertexShader: `varying vec2 coord;
       void main(){coord=uv;vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);center.xy+=position.xy;gl_Position=projectionMatrix*center;}`,
          fragmentShader: vapor,
        }),
      )
      mist.position.set(p.x + Math.sin(j * 3.7 + i) * 2, j * 0.66 + 0.82, p.z + 1.3 + j * 1.62)
      group.add(mist)
    }
  }
  return group
}
