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

// Shared across the landscape, flumes, traffic and sky. Time is simulation time.
export const tideClock = { value: 0 }
export const artSheet: { value: T.Texture | null } = { value: null }
const grain = { value: pigmentTile() }
const sunlight = { value: new T.Vector3(-0.84, 0.68, -0.25) }

const pigment = `
uniform float time;
uniform sampler2D art;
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
// Both the water and the sky continue this band at the far clip plane.
// The narrow light strip belongs to the sky above the darker sea.
vec3 horizonColor(vec3 ray) {
 float west=max(0.,dot(ray.xz,vec2(-.83,-.557)));
 float gleam=west*west;
 float rim=1.-smoothstep(.0,.022,abs(ray.y-.004));
 vec3 sea=mix(vec3(.275,.453,.534),vec3(.492,.663,.738),smoothstep(-.21,-.014,ray.y));
 // A cooler strip of sea separates the silver water from the cloud base.
 sea-=vec3(.038,.076,.064)*smoothstep(-.068,-.003,ray.y);
 vec3 bank=vec3(.786,.887,.916);
 vec3 color=mix(sea,bank,smoothstep(-.0028,.0038,ray.y));
 return color+vec3(.096,.074,.042)*(rim+.75*gleam);
}
vec3 skyColor(vec3 ray) {
 float slope=max(0.,ray.y);
 vec3 solar=normalize(vec3(-.84,.32,-.56));
 float gap=length(ray-solar);
 float glow=exp(-3.9*gap);
 vec3 blue=mix(vec3(.75,.885,.915),vec3(.155,.37,.576),smoothstep(.0,.425,slope));
 vec3 sky=blue;
 if(textureSize(art,0).x>1){
   // A continuous panorama with an overlap at each repeat. Use angular
   // gradients before wrapping, so the join survives a slow orbit.
   float bearing=atan(ray.x,-ray.z)-.393+sin(.009*time)*.013;
   float phase=fract(.5+bearing*(3./6.28318530718));
   float bias=sin(5.*bearing)*.015+sin(2.*bearing)*.026;
   float altitude=.514+clamp(slope*.826+.084+bias,0.,.476);
   vec2 st=vec2(.1+.8*phase,altitude);
   vec2 uv=vec2(bearing*.381972,altitude);
   vec2 gx=dFdx(uv),gy=dFdy(uv);
   vec3 stroke=textureGrad(art,st,gx,gy).rgb;
   if(phase<.11||phase>.89){
     vec3 next=textureGrad(art,st+vec2(phase<.5?.8:-.8,0.),gx,gy).rgb;
     stroke=mix(stroke,next,.5*(1.-smoothstep(.0,.11,min(phase,1.-phase))));
   }
   // Retain blue light in the shaded cloud masses and reserve pearl for
   // their bright rims. Keep more blue sky between the billows.
   float cloud=smoothstep(.22,.62,stroke.r);
   float lift=smoothstep(.44,.983,dot(stroke,vec3(.32,.54,.14)));
   vec3 light=mix(vec3(.41,.573,.688),vec3(.997,.99,.958),lift);
   vec3 air=mix(blue,stroke*vec3(.933,.867,.829)+vec3(.061,.079,.046),.68);
   vec3 pearl=mix(stroke,light,.77);
   sky=mix(blue,mix(air,pearl,cloud),smoothstep(-.032,.048,ray.y)*(1.-smoothstep(.43,.88,ray.y)));
 }else{
   vec2 p=ray.xz/(slope+.06);
   float veil=brush(p*1.1);
   float cloud=smoothstep(.52,.87,brush(p*2.35+veil*.93)+.19*brush(p*6.4));
   sky=mix(sky,vec3(.959,.972,.946),cloud*smoothstep(.003,.14,slope));
 }
 sky=mix(sky,vec3(.996,.866,.651),glow*.42);
 sky+=vec3(.311,.191,.063)*glow+vec3(.47,.37,.263)*exp(-17.*gap);
 sky+=vec3(.91,.814,.57)*(1.-smoothstep(.015,.021,gap));
 return mix(horizonColor(ray),sky,smoothstep(.003,.051,ray.y));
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
uniform vec3 base,emission;
vec3 air(vec3 color,vec3 q,float veil) {
 vec3 line=q-cameraPosition;
 vec3 ray=normalize(line);
 float overhead=birdseye();
 float span=max(.1,length(line.xz)+8.*(veil-.5));
 float dust=pow(max(0.,dot(ray,normalize(vec3(-.72,.1,-.56)))),7.);
 // Keep sunlit limestone distinct from the distant shore. The ground and
 // vegetation share this distance scale, including at the water's edge.
 float bank=.265*smoothstep(76.,280.,span)+.152*smoothstep(255.,533.,span)+.19*smoothstep(434.,1150.,span);
 float streaks=brush(q.xy*vec2(.014,.007)+q.z*.005);
 float goldBeam=smoothstep(.292,.642,streaks)*dust*smoothstep(80.,315.,span);
 float weight=(bank+.009*dust+.034*goldBeam)*(1.-.91*overhead);
 vec3 haze=mix(vec3(.472,.609,.706),vec3(.894,.821,.703),dust*.39);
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
 float patina=(sweep-.48)*.27+(chips-.5)*.132+.072*cuts;
 vec3 tint=pow(max(base*paint,vec3(.001)),vec3(.45));
 float gold=smoothstep(.18,.235,metal);
 float rust=smoothstep(.14,.31,tint.r-tint.g);
 float tile=smoothstep(.008,.113,tint.g-tint.r);
 float lantern=smoothstep(.65,.94,tint.r)*smoothstep(.20,.35,tint.r-tint.b)*(1.-gold);
 float high=smoothstep(3.,46.,world.y);
 float rim=pow(1.-clamp(dot(N,V),0.,1.),4.)*visibility;
 float glint=pow(max(0.,dot(N,normalize(L+V))),27.);
 float value=dot(tint,vec3(.29,.57,.14));
 float range=length(cameraPosition-world);
 float matte=(1.-smoothstep(.0,.009,metal))*(1.-smoothstep(9.,27.,range));
 vec3 localTint=tint;
 tint=mix(vec3(value),tint,.94);
 tint+=rust*vec3(.041,.02,-.01)+tile*vec3(-.041,.051,.056);
 // Directional facade and roof projections. Sample only the inside of a
 // swatch even at texture boundaries and use the unwrapped gradients.
 if(textureSize(art,0).x>1){
    float slope=1.-abs(N.y);
    float roof=step(.16,N.y)*step(.75,slope+.5)*step(tint.r,tint.b+.04);
    vec2 grid=vec2(abs(N.x)>abs(N.z)?world.z:world.x,world.y);
    if(abs(N.y)>.82)grid=world.xz;
    float section=gold>.35?2.:roof>.35?1.:0.;
    vec2 u=grid*mix(vec2(.121,.126),vec2(.172,.168),roof);
    vec2 st=(fract(u)*.943+.028)*vec2(.25,.5)+vec2(section*.25,0.);
    vec3 surfaceColor=textureGrad(art,st,dFdx(u)*vec2(.25,.5),dFdy(u)*vec2(.25,.5)).rgb;
    vec2 wear=surface*.031;
    vec2 span=vec2(.244,.481);
    float chip=textureGrad(art,vec2(.753,.005)+fract(wear)*span,dFdx(wear)*span,dFdy(wear)*span).r-.47;
    float dry=dot(surfaceColor,vec3(.3,.55,.15))-mix(mix(.78,.28,roof),.48,gold);
    tint*=1.+(.55*dry+.245*chip)*(1.-smoothstep(110.,500.,range));
    tint=mix(tint,surfaceColor,.21*gold+.08*roof);
    if(gold<.3&&roof<.3&&tint.r>.49&&tint.g>.39)tint=mix(tint,vec3(.893,.87,.777),.36);
 }
 // Keep the vertex colors of small matte forms. Directional light
 // reflected from the paving reveals their shaded faces and folds.
 tint=mix(tint,localTint,.88*matte);
 // Sky light fills the shaded walls. The clearer, warmer key from the
 // west separates roof planes from the cooler streets below.
 float open=smoothstep(-.16,.83,N.y);
 vec3 bounce=mix(vec3(.316,.367,.454),vec3(.532,.591,.688),high);
 bounce*=.954+.19*open+.10*min(N.y,0.);
 float fill=smoothstep(.11,.77,N.z*.62-N.x*.4)*(.57+.43*high);
 float cloud=smoothstep(.242,.728,brush(world.xz*.014+world.y*.0035));
 // Pale surfaces pick up reflected light from the opposite bank. Weight
 // the broad light by the base pigment, independent of masonry texture.
 float pale=(1.-gold)*smoothstep(.445,.698,value);
 bounce+=vec3(.173,.15,.104)*fill;
 bounce+=vec3(.248,.213,.137)*pale*fill*(.37+.7*cloud);
 float reflected=matte*(.32+.68*smoothstep(-.55,.75,N.z*.72-N.x*.36-N.y*.55));
 bounce+=vec3(.252,.213,.164)*reflected;
 float beam=pow(key,.81)*visibility*(.76+.42*cloud);
 vec3 sun=vec3(1.039,.974,.802)*beam;
 vec3 color=tint*(bounce+sun)*(.967+patina);
 color+=vec3(.022,.026,.057)*(1.-beam);
 // Compress highlights before writing to the 8-bit scene buffer, leaving
 // room for the narrow reflection on the sunward edge of raised metal.
 color*=1.-.14*birdseye()*max(0.,N.y);
 float sparkle=glint*(.064+.48*metal)*visibility;
 float chased=.46+.24*cuts+.30*smoothstep(.35,.76,sweep);
 color+=gold*vec3(.265,.156,.051)*chased*(.54+.35*high+.61*beam);
 color+=vec3(.981,.871,.645)*(rim*.27*key+sparkle+.195*lantern);
 vec3 excess=max(color-.785,vec3(0.));
 color-=excess*excess/(excess+.246);
 float verdigris=smoothstep(.07,.17,metal)*(1.-gold)*smoothstep(.625,.773,sweep-.1*chips);
 color=mix(color,vec3(.19,.435,.39)*(.65+.4*high),verdigris*.485);
 color*=mix(1.,.656+.28*cloud,birdseye());
 color=mix(color,vec3(.29,.375,.414),birdseye()*.18);
 // The aerated streams have the soft highlight of a wet dielectric.
 #ifdef AERATED
   float thread=brush(vec2(world.x*10.,world.y*.31+world.z*.23+time*2.7));
   color=tint*vec3(.759,.79,.814)+vec3(.014,.028,.052);
   color+=vec3(.89,.962,.95)*(smoothstep(.527,.76,thread)*.265+patina*.62);
 #endif
 // Emissive vertex paint is independent of the direction of the sun.
 color+=emission*pow(max(paint*base,vec3(.0001)),vec3(.66))*.74;
 gl_FragColor=vec4(air(color,world,sweep),1.);
}`

const water =
  light +
  `
uniform float height, divide, lockWidth,meters;
uniform mat4 projectionMatrix;
uniform sampler2D deepField;
uniform vec3 chart;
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
 float cloud=brush(p*.016+gust*1.72+vec2(time*.018,time*.003));
 float roll=brush(p*.057+gust*3.25);
 float tide=brush(p*.117+gust*5.18);
 vec3 sea=mix(vec3(.067,.103,.155),vec3(.174,.281,.335),cloud);
 sea+=vec3(.07,.106,.145)*(roll-.43)+.049*(tide-.5);
 float cover=smoothstep(.46,.79,cloud+.32*(roll-.5))*smoothstep(.32,.68,gust.x);
 sea+=vec3(.126,.161,.168)*cover;
 return sea*(.76+.24*lightness);
}

vec3 chartWater(vec2 p){
 vec2 q=p/chart.z+chart.xy;
 vec2 uv=vec2(.5,.5)+q/vec2(200.,-110.);
 float shore=texture2D(deepField,uv).r;
 shore=mix(shore,1.,smoothstep(.50,.54,max(abs(uv.x-.5),abs(uv.y-.5))));
 float broad=brush(q*.068+vec2(time*.013,0.));
 vec3 blue=offshore(q*3.1+vec2(time*.022,0.),.85);
 blue=mix(blue*.58,vec3(.21,.32,.366),exp(-shore*shore*2.)*(.46+.47*broad));
 blue+=vec3(.07,.12,.128)*exp(-17.*shore*shore)*broad;
 return blue+smoothstep(.52,.85,brush(q*.105+1.66*broad))*.11;
}

void main(){
 vec3 ray=normalize(world-cameraPosition);
 // Project distant offshore brushwork onto one sea datum to meet cleanly
 // across the change in level. Near piers and wakes, keep the exact world UV.
 float coast=max(smoothstep(lockWidth,lockWidth*1.65,abs(world.x)),
                 smoothstep(185.,465.,cameraPosition.y));
 float shift=world.y*coast/max(.012,-ray.y);
 vec2 p=world.xz+ray.xz*shift;
 float d=distance(world,cameraPosition)+shift;
 float overhead=birdseye();
 float farScale=smoothstep(1240.,6200.,cameraPosition.y);
 // At any camera altitude the last visible strip of the basin must
 // meet the sky exactly. gl_FragCoord.w is reciprocal view distance.
 float farClip=projectionMatrix[3][2]/(projectionMatrix[2][2]+1.);
 float limit=smoothstep(.70,.955,1./(gl_FragCoord.w*farClip));
 vec3 horizon=horizonColor(ray);
 if(farScale>=1.){
    gl_FragColor=vec4(mix(chartWater(p),horizon,limit),1.);return;
 }
 vec2 current=vec2(.14*time,.65*time);
 float h=brush((p-current)*.105);
 float chop=brush((p-current*.37)*vec2(1.61,8.6)+h*2.7);
 float wave=brush((p-current*.69)*vec2(.41,2.1)+h*1.7+sin(time*.88+p.x*.54)*.28);
 float surf=spray(world);
 float lightness=getShadowMask();
 float upper=mix(smoothstep(height-.6,height,world.y),
                 smoothstep(-160.,210.,-p.y-divide),coast);
 float facing=pow(1.-clamp(-ray.y,0.,1.),2.);
 float line=smoothstep(.51,.69,wave*.69+chop*.31);
 vec3 deep=mix(vec3(.045,.157,.197),vec3(.147,.407,.46),h);
 vec3 shallow=mix(vec3(.177,.367,.454),vec3(.55,.704,.775),facing+.14*wave);
 vec3 col=mix(deep,shallow,upper);
 col+=vec3(.32,.44,.49)*(.42*(wave-.45)+.25*(chop-.47)+.25*line);
 col*=.52+.48*lightness;
 // Grazing light leaves broken, bright facets in the current. Keep the
 // reflections legible at long range by growing the facets with distance.
 vec2 local=p+vec2(0.,divide);
 float stretch=1./(1.+.006*max(0.,-local.y));
 vec2 ripples=(local-current*.44)*vec2(1.36,mix(7.6,2.4,upper))*stretch;
 float flash=wash(ripples+h+sin(time*.92+p.x*.2)*.24)+.31*(chop-.5)+.28*(wave-.5);
 flash+=.82*upper*(wash(ripples*vec2(.79,.43)+12.)-.5);
 // Grow the highlight transition with the pixel footprint. Small wave
 // facets coalesce into flecks instead of switching on and off as we pan.
 float spread=min(.10,.31*fwidth(flash));
 float glitter=smoothstep(.75+.104*upper-spread,.88+.133*upper+spread,flash);
 glitter*=1.-.62*smoothstep(88.,260.,cameraPosition.y);
 float lane=pow(max(0.,dot(ray.xz/max(length(ray.xz),.001),normalize(vec2(-.71,-.72)))),17.);
 float back=smoothstep(65.,234.,d);
 vec3 ivory=vec3(1.,.907,.724);
 col=mix(col,vec3(.353,.527,.614),back*upper*.65);
 col+=ivory*lane*(.07+.053*upper+.076*wave)*lightness;
 col+=ivory*glitter*(.021+.057*upper+lane*.305)*(.32+.68*lightness)*(1.-.83*smoothstep(.24,.67,-ray.y));
 col=mix(col,vec3(.768,.874,.829),surf*smoothstep(.296,.70,chop+.16*wave));
 // The same surface recedes into a cool offshore wash from above. Only
 // shallow rays approach the horizon, regardless of the camera's altitude.
 if(overhead>0.){
   vec2 atlasUV=vec2(.5,.5)+p/vec2(200.,-110.)/meters;
   vec2 edge=abs(atlasUV-.5);
   float depth=mix(texture2D(field,atlasUV).r,1.,smoothstep(.42,.50,max(edge.x,edge.y)));
   float shoal=exp(-19.*depth*depth)*(.79+.35*h);
   col=mix(col,offshore(p,lightness)+shoal*vec3(.079,.142,.159),overhead);
 }
 if(farScale>0.)col=mix(col,chartWater(p),farScale);
 float silver=(1.-smoothstep(.085,.44,-ray.y))*(1.-farScale);
 float fog=silver*smoothstep(515.,4360.+cameraPosition.y,d);
 col=mix(col,horizon,max(fog,limit));
 // A broken reflection reaches toward the horizon and vanishes before
 // the end of the water surface, along with the near ripple pattern.
 col+=ivory*silver*(.045+.097*lane)*glitter*(1.-limit);
 // Water stores the ripple in alpha for the reflected scene pass.
 gl_FragColor=vec4(col,mix(.08+.47*wave+.19*chop,1.,max(farScale,max(fog,limit))));
}`

const vapor =
  pigment +
  `
varying vec2 coord;
uniform float seed;
void main(){
 vec2 uv=coord*2.-1.;
 float fade=max(0.,1.-dot(uv,uv));
 float wash1=brush(uv*vec2(2.4,3.8)+seed-vec2(time*.18,time*.39));
 float curls=brush(uv*vec2(5.,6.)+wash1*2.6-time*.28);
 float cloud=.61*wash1+.39*curls;
 vec3 mist=mix(vec3(.45,.664,.745),vec3(.91,.957,.879),smoothstep(.235,.724,cloud));
 gl_FragColor=vec4(mist,fade*(.085+.54*smoothstep(.331,.686,cloud)));
}`

function surface(fragmentShader: string, vertexColors = false) {
  return new T.ShaderMaterial({
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      grain,
      sunlight,
      time: tideClock,
      art: artSheet,
    },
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
      finish.uniforms.emission = {
        value: (material.emissive?.clone() ?? new T.Color(0)).multiplyScalar(
          material.emissiveIntensity ?? 1,
        ),
      }
      finish.uniforms.metal = { value: material.metalness ?? 0 }
      if (material.roughness < 0.55 && material.metalness < 0.05) finish.defines.AERATED = 1
      return finish
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(painted) : painted(mesh.material)
    mesh.castShadow = mesh.receiveShadow = true
  })
}

export function createBasin(
  settings: Basin,
  field: T.Texture,
  meters: number,
  deepField: T.Texture = field,
  chart = new T.Vector3(0, 0, meters),
) {
  const group = new T.Group()
  const springs = settings.spray.map(([x, y, r]) => new T.Vector4(x, 0, -y, r))
  const pool = surface(water)
  pool.defines.SPRING_COUNT = springs.length
  pool.uniforms.springs = { value: springs }
  pool.uniforms.deepField = { value: deepField }
  pool.uniforms.chart = { value: chart }
  pool.uniforms.field = { value: field }
  pool.uniforms.meters = { value: meters }
  pool.uniforms.height = { value: settings.level }
  pool.uniforms.divide = { value: settings.divide }
  pool.uniforms.lockWidth = {
    value: Math.max(12, ...springs.map((p) => Math.abs(p.x) + p.w)) * 1.28,
  }
  pool.side = T.FrontSide
  const span = 200000
  // Concentrate vertices near the lock and both basin origins. Projecting
  // a single 400 km triangle against a 2 cm wake loses depth precision.
  const surfaceGeometry = new T.PlaneGeometry(span * 2, span, 32, 32)
  const pos = surfaceGeometry.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / span,
      y = pos.getY(i) / span
    pos.setXY(
      i,
      span * (x - Math.sin(Math.PI * x) / Math.PI),
      span * (y - Math.sin(4 * Math.PI * y) / (4 * Math.PI)),
    )
  }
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
      uniforms: { grain, sunlight, time: tideClock, art: artSheet },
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
          uniforms: { grain, time: tideClock, seed: { value: i * 11 + j * 3.1 } },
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
