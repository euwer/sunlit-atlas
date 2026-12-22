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
vec3 skyColor(vec3 ray) {
 float slope=max(0.,ray.y);
 vec3 solar=normalize(vec3(-.56,.212,-.848));
 float gap=length(ray-solar);
 float glow=exp(-3.75*gap);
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
 if(textureSize(art,0).x>1){
   float bearing=atan(ray.x,-ray.z)+.16+sin(.009*time)*.013;
   // Wrap without mirroring the same cloud at each sector boundary.
   float phase=fract(.5+bearing*(3./6.28318530718));
   float bias=sin(5.*bearing)*.012+sin(2.*bearing)*.031;
   float altitude=.514+clamp(slope*.89+.051+bias,0.,.476);
   float horizontal=.125+.75*phase;
   vec3 stroke=textureLod(art,vec2(horizontal,altitude),0.).rgb;
   if(phase<.16||phase>.84){
     vec3 next=textureLod(art,vec2(horizontal+(phase<.5?.75:-.75),altitude),0.).rgb;
     stroke=mix(stroke,next,.5*(1.-smoothstep(.0,.16,min(phase,1.-phase))));
   }
   stroke=mix(stroke,vec3(dot(stroke,vec3(.28,.61,.11))),.17);
   stroke=stroke*vec3(.99,1.,.959)+vec3(.026,.015,.0);
   sky=mix(sky,stroke,.94*smoothstep(-.026,.041,ray.y)*(1.-smoothstep(.43,.88,ray.y)));
   sky+=vec3(.15,.102,.056)*glow*.52;
 }
 // Strong side light crosses the cloud bank. Preserve cool zenith blues.
 float horizon=1.-smoothstep(.0,.53,slope);
 float ivory=smoothstep(.55,.88,dot(sky,vec3(.29,.59,.12)));
 sky=mix(sky,sky*vec3(1.09,.962,.829)+vec3(.027,.014,.002),.36+.5*horizon);
 sky=mix(sky,vec3(.94,.705,.46),glow*(.54+.12*ivory));
 sky+=vec3(.34,.21,.095)*glow+vec3(.67,.47,.273)*exp(-17.*gap);
 sky+=vec3(.99,.88,.51)*(1.-smoothstep(.018,.021,gap));
 return mix(vec3(.637,.785,.847),sky,smoothstep(-.044,.009,ray.y));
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
 float bank=.13*smoothstep(130.,295.,span)+.132*smoothstep(260.,525.,span)+.28*smoothstep(435.,1150.,span);
 float streaks=brush(q.xy*vec2(.014,.007)+q.z*.005);
 float goldBeam=smoothstep(.292,.642,streaks)*dust*smoothstep(80.,315.,span);
 float weight=(bank+.009*dust+.034*goldBeam)*(1.-.91*overhead);
 vec3 haze=mix(vec3(.378,.557,.696),vec3(.872,.718,.511),dust*.45);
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
    float chip=textureLod(art,vec2(.753,.005)+fract(surface*.031)*vec2(.244,.481),.0).r-.47;
    float dry=dot(surfaceColor,vec3(.3,.55,.15))-mix(mix(.78,.28,roof),.48,gold);
    tint*=1.+(.77*dry+.29*chip)*(1.-smoothstep(110.,500.,distance(cameraPosition,world)));
    tint=mix(tint,surfaceColor,.21*gold+.08*roof);
    if(gold<.3&&roof<.3&&tint.r>.49&&tint.g>.39)tint=mix(tint,vec3(.855,.838,.727),.26);
 }
 // Cool shadow light from below, warm bounced light above street level.
 vec3 bounce=mix(vec3(.347,.366,.449),vec3(.542,.578,.654),high)*(.945+.24*N.y);
 vec3 sun=vec3(1.19,.937,.624)*pow(key,.778)*visibility;
 float glowBounce=smoothstep(.1,.77,N.z*.62-N.x*.4)*(.57+.43*high);
 bounce+=vec3(.194,.153,.105)*glowBounce;
 // Late sunlight reaches the crowns of buildings in broken bands.
 float washLight=smoothstep(.22,.72,brush(world.xz*.014+world.y*.0035));
 sun*=.82+.24*washLight;
 vec3 color=tint*(bounce+sun)*(.93+patina);
 color+=vec3(.027,.025,.048)*(1.-key);
 // On a steep view keep the sunny roof planes warm without clipping them.
 color*=1.-.14*birdseye()*max(0.,N.y);
 color+=vec3(.99,.788,.494)*(rim*.43*key+glint*(.12+metal*.99)*visibility+.29*lantern);
 // Catch reflected sunlight at the edge of raised metal and chip it with age.
 float chased=.36+.43*cuts+.21*smoothstep(.35,.76,sweep);
 color+=gold*vec3(.368,.212,.079)*chased*(.73+.37*high+.5*rim);
 float verdigris=smoothstep(.07,.17,metal)*(1.-gold)*smoothstep(.625,.773,sweep-.1*chips);
 color=mix(color,vec3(.19,.435,.39)*(.65+.4*high),verdigris*.485);
 float clouds=smoothstep(.234,.733,brush(world.xz*.011));
 color*=mix(1.,.656+.28*clouds,birdseye());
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

void main(){
 vec3 ray=normalize(world-cameraPosition);
 // Project distant offshore brushwork onto one sea datum to meet cleanly
 // across the change in level. Near piers and wakes, keep the exact world UV.
 float coast=smoothstep(lockWidth,lockWidth*1.65,abs(world.x));
 float shift=world.y*coast/max(.088,-ray.y);
 vec2 p=world.xz+ray.xz*shift;
 float d=distance(world,cameraPosition)+shift;
 float overhead=birdseye();
 float farScale=smoothstep(1240.,6200.,cameraPosition.y);
 if(farScale>=1.){
    vec2 q=p/chart.z+chart.xy;
    vec2 uv=vec2(.5,.5)+q/vec2(200.,-110.);
    float shore=texture2D(deepField,uv).r;
    shore=mix(shore,1.,smoothstep(.50,.54,max(abs(uv.x-.5),abs(uv.y-.5))));
    float broad=brush(q*.068+vec2(time*.013,0.));
    vec3 blue=offshore(q*3.1+vec2(time*.022,0.),.85);
    blue=mix(blue*.58,vec3(.21,.32,.366),exp(-shore*shore*2.)*(.46+.47*broad));
    blue+=vec3(.07,.12,.128)*exp(-17.*shore*shore)*broad;
    float vapor=smoothstep(.52,.85,brush(q*.105+1.66*broad));
    gl_FragColor=vec4(blue+vapor*.11,1.);return;
 }
 vec2 current=vec2(.14*time,.65*time);
 float h=brush((world.xz-current)*.105);
 float chop=brush((world.xz-current*.37)*vec2(1.61,8.6)+h*2.7);
 float wave=brush((world.xz-current*.69)*vec2(.41,2.1)+h*1.7+sin(time*.88+world.x*.54)*.28);
 float surf=spray(world);
 float lightness=getShadowMask();
 float upper=mix(smoothstep(height-.6,height,world.y),
                 smoothstep(-160.,210.,-p.y-divide),coast);
 float facing=pow(1.-clamp(-ray.y,0.,1.),2.);
 float line=smoothstep(.54,.65,wave*.69+chop*.31);
 vec3 deep=mix(vec3(.045,.157,.197),vec3(.147,.407,.46),h);
 vec3 shallow=mix(vec3(.159,.331,.414),vec3(.50,.676,.78),facing+.14*wave);
 vec3 col=mix(deep,shallow,upper);
 col+=vec3(.32,.44,.49)*(.42*(wave-.45)+.25*(chop-.47)+.25*line);
 col*=.52+.48*lightness;
 // Grazing light leaves broken, bright facets in the current. Keep the
 // reflections legible at long range by growing the facets with distance.
 vec2 local=vec2(world.x,world.z+divide);
 float stretch=1./(1.+.006*max(0.,-local.y));
 vec2 ripples=(local-current*.44)*vec2(1.36,mix(7.6,2.4,smoothstep(height-.6,height,world.y)))*stretch;
 float flash=wash(ripples+h+sin(time*.92+p.x*.2)*.24)+.31*(chop-.5)+.28*(wave-.5);
 flash+=.82*upper*(wash(ripples*vec2(.79,.43)+12.)-.5);
 float glitter=smoothstep(.758+.095*upper,.843+.119*upper,flash);
 glitter*=1.-.62*smoothstep(88.,260.,cameraPosition.y);
 float lane=pow(max(0.,dot(ray.xz/max(length(ray.xz),.001),normalize(vec2(-.56,-.848)))),12.);
 float back=smoothstep(65.,234.,d);
 vec3 ivory=vec3(1.,.827,.583);
 col=mix(col,vec3(.239,.451,.56),back*upper*.63);
 col+=ivory*lane*(.07+.053*upper+.076*wave)*lightness;
 col+=ivory*glitter*(.024+.068*upper+lane*.51)*(.32+.68*lightness)*(1.-.83*smoothstep(.24,.67,-ray.y));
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
 if(farScale>0.) {
   vec2 q=p/chart.z+chart.xy;
   vec2 uv=vec2(.5)+q/vec2(200.,-110.);
   float shore=texture2D(deepField,uv).r;
   shore=mix(shore,1.,smoothstep(.50,.54,max(abs(uv.x-.5),abs(uv.y-.5))));
   float broad=brush(q*.068+vec2(time*.013,0.));
   vec3 blue=mix(offshore(q*3.1+vec2(time*.022,0.),.85)*.58,vec3(.21,.32,.366),exp(-shore*shore*2.)*(.46+.47*broad));
   blue+=vec3(.07,.12,.128)*exp(-17.*shore*shore)*broad;
   col=mix(col,blue+smoothstep(.52,.85,brush(q*.105+1.66*broad))*.11,farScale);
 }
 float fog=(1.-smoothstep(.058,.49,-ray.y))*smoothstep(590.,1480.+cameraPosition.y,d);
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
