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
varying vec3 world,paint,normalW,materialPoint,materialNormal;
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
 // Mesh coordinates can be quantized. Restore their scale in metres,
 // keeping the finish on the object when a vessel moves or banks.
 materialPoint=position*vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));
 materialNormal=normal;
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
export const finishSheet: { value: T.Texture | null } = { value: null }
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
uniform sampler2D finishArt;
uniform float roughness;
varying vec3 materialPoint,materialNormal;

// Mirror inside one swatch. Differentiate the continuous coordinates,
// then flip each gradient to follow the mirrored surface. The inset grows
// with the texel footprint to stop a coarse mip picking up its neighbor.
vec3 swatch(sampler2D sheet,vec2 uv,vec2 corner,vec2 span){
 vec2 tile=1.-abs(2.*fract(.5*uv)-1.);
 vec2 flip=1.-2.*mod(floor(uv),2.);
 vec2 gx=dFdx(uv)*flip;
 vec2 gy=dFdy(uv)*flip;
 float footprint=max(length(gx),length(gy));
 float limit=min(1.,.04/max(.00001,footprint));
 float pad=min(.065,.003+1.55*footprint);
 vec2 st=corner+span*clamp(tile,vec2(pad),vec2(1.-pad));
 return textureGrad(sheet,st,gx*limit*span,gy*limit*span).rgb;
}

vec3 air(vec3 color,vec3 q,float veil,float shaft) {
 vec3 line=q-cameraPosition;
 vec3 ray=normalize(line);
 float overhead=birdseye();
 float span=max(.1,length(line.xz)+8.*(veil-.5));
 float dust=pow(max(0.,dot(ray,normalize(vec3(-.72,.1,-.56)))),7.);
 // Let the middle planes keep their enamel darks. Compress contrast in
 // the next bank of buildings toward slate rather than lifting to white.
 float bank=.338*smoothstep(135.,277.,span)+.115*smoothstep(265.,537.,span)+.158*smoothstep(440.,1150.,span);
 float weight=bank*(1.-.91*overhead);
 vec3 haze=mix(vec3(.415,.525,.622),vec3(.816,.767,.68),dust*(.24+.17*shaft));
 return mix(color,haze,weight);
}
void main(){
 vec3 N=normalize(normalW)*(gl_FrontFacing ? 1. : -1.);
 vec3 V=normalize(cameraPosition-world);
 vec3 L=normalize(sunlight);
 float key=max(0.,dot(N,L));
 float visibility=getShadowMask();
 // Cross the broad planes of stone with cut, mostly vertical brushwork.
 vec3 P=materialPoint;
 vec2 surface=vec2(P.x*.91+P.z*.71,P.y+.32*P.z);
 float sweep=brush(surface*vec2(.75,.245));
 vec2 dragged=surface*vec2(4.,.95)+.75*sweep;
 float chips=brush(dragged);
 float cuts=smoothstep(.57,.69,.65*chips+.35*sweep);
 float patina=(sweep-.48)*.233+(chips-.5)*.105+.064*cuts;
 vec3 tint=pow(max(base*paint,vec3(.001)),vec3(.45));
 float gold=smoothstep(.16,.221,metal);
 float glass=smoothstep(.085,.108,metal)*(1.-smoothstep(.565,.7,roughness))*(1.-gold);
 float rust=smoothstep(.14,.31,tint.r-tint.g);
 float tile=smoothstep(.008,.113,tint.g-tint.r);
 float lantern=smoothstep(.08,.57,emission.r)*smoothstep(.12,.34,tint.r-tint.b);
 float high=smoothstep(3.,46.,world.y);
 float rim=pow(1.-clamp(dot(N,V),0.,1.),4.)*visibility;
 float glint=pow(max(0.,dot(N,normalize(L+V))),18.);
 float value=dot(tint,vec3(.29,.57,.14));
 float range=length(cameraPosition-world);
 float matte=(1.-smoothstep(.0,.009,metal))*(1.-smoothstep(9.,27.,range));
 vec3 localTint=tint;
 tint=mix(vec3(value),tint,.94);
 tint+=rust*vec3(.045,.015,-.005)+tile*vec3(-.015,.026,.031);
 // Keep courses level across corners. Steep roof planes take the long
 // axis from their ridge and flatter ones take the overhead projection.
 vec3 face=abs(normalize(materialNormal));
 vec2 grid=vec2(face.x>face.z ? P.z : P.x,P.y);
 if(face.y>max(face.x,face.z))grid=P.xz;
 float roof=step(.145,N.y)*step(.038,metal)*(1.-step(.16,metal));
 float panel=roof*max(step(.5,glass),step(.105,localTint.g-localTint.r));
 float bronze=step(.16,metal);
 float stone=smoothstep(.002,.009,metal)*(1.-smoothstep(.023,.037,metal))*smoothstep(.64,.8,roughness);
 float dry=0.;
 float detail=1.-smoothstep(80.,390.,range);
 if(textureSize(finishArt,0).x>1){
    // At full scale each repeat covers eight limestone courses or ten
    // rows of slate. TextureLoader puts the upper row above v = 0.5.
    vec2 repeatSize=mix(vec2(5.2,3.8),vec2(3.92,2.95),roof);
    repeatSize=mix(repeatSize,vec2(2.42,1.8),bronze);
    repeatSize=mix(repeatSize,vec2(6.32,4.35),panel);
    vec2 corner=.5*vec2(roof,1.-bronze-panel);
    vec3 coat=swatch(finishArt,grid/repeatSize,corner,vec2(.5));
    float mean=mix(mix(.782,.246,roof),.409,bronze);
    mean=mix(mean,.546,panel);
    dry=dot(coat,vec3(.27,.59,.14))-mean;
    float amount=.875*stone+1.04*roof+.856*bronze;
    tint*=1.+amount*dry*detail;
    tint=mix(tint,coat,(.06*stone+.084*roof+.19*bronze+.135*panel)*detail);
 }else if(textureSize(art,0).x>1){
    vec2 u=grid*mix(vec2(.13,.162),vec2(.219,.232),roof);
    vec3 coat=swatch(art,u,vec2(.25*(roof+2.*bronze),0.),vec2(.25,.5));
    dry=dot(coat,vec3(.27,.59,.14))-mix(mix(.78,.28,roof),.48,bronze);
    tint*=1.+.55*dry*detail;
    tint=mix(tint,coat,(.19*bronze+.08*roof)*detail);
 }
 if(textureSize(art,0).x>1){
    float chip=swatch(art,surface*.053,vec2(.75,0.),vec2(.25,.5)).r-.47;
    tint*=1.+.243*chip*detail;
 }
 float limestone=stone*smoothstep(.43,.76,value);
 tint=mix(tint,vec3(.885,.848,.729),.2*limestone);
 // Keep the vertex colors of small matte forms. Directional light
 // reflected from the paving reveals their shaded faces and folds.
 tint=mix(tint,localTint,.88*matte);
 // Sky light fills the shaded walls. The clearer, warmer key from the
 // west separates roof planes from the cooler streets below.
 float open=smoothstep(-.19,.8,N.y);
 vec3 bounce=mix(vec3(.314,.361,.445),vec3(.49,.557,.674),high);
 bounce*=.925+.209*open+.11*min(N.y,0.);
 // Project one broad band of cloud shade along the shadow light. The
 // same break in the clouds runs down the wall and across the roof.
 vec2 lightPlane=world.xz-world.y*L.xz/L.y;
 float cloud=smoothstep(.291,.678,brush(lightPlane*vec2(.014,.019)));
 // Smaller openings in the same cloud cast broken shafts across the
 // pavement. The bounce off the paving reaches the adjoining wall.
 float shaft=smoothstep(.443,.655,brush(lightPlane*vec2(.081,.128))+.084*(sweep-.5));
 float fill=smoothstep(.035,.854,N.z*.694-N.x*.453)*(.52+.48*high);
 // Pale surfaces pick up reflected light from the opposite bank. Weight
 // the broad light by the base pigment, independent of masonry texture.
 float pale=(1.-gold)*smoothstep(.445,.698,value);
 bounce+=vec3(.165,.144,.103)*fill;
 bounce+=vec3(.322,.27,.164)*pale*fill*(.38+.718*cloud);
 bounce+=vec3(.24,.18,.097)*shaft*stone*(.22+.56*open+.47*fill);
 float reflected=matte*(.32+.68*smoothstep(-.55,.75,N.z*.72-N.x*.36-N.y*.55));
 bounce+=vec3(.252,.213,.164)*reflected;
 float beam=pow(key,.81)*visibility*(.683+.482*cloud+.163*shaft);
 vec3 sun=vec3(1.112,.962,.733)*beam;
 vec3 color=tint*(bounce+sun)*(.967+patina);
 color+=mix(vec3(.025,.025,.048),vec3(.017,.041,.067),open)*(1.-beam);
 // Glazing reflects the sky above the opposite cornice. Grazing angles
 // retain more of that light without painting a glow over nearby stone.
 float facing=clamp(dot(N,V),0.,1.);
 float elevation=reflect(-V,N).y+.13*dry*detail;
 float skyView=smoothstep(-.28,.6,elevation);
 vec3 skyGlass=mix(vec3(.234,.336,.374),vec3(.648,.802,.821),skyView);
 // The reflected cloud rim slides over curved glazing. Vary its angle
 // slightly by pane and keep the highlight within the glass silhouette.
 float glaze=max(glass,.7*panel);
 float fleck=1.-smoothstep(.028,.206,abs(elevation-.258));
 float reflection=glaze*(.121+.096*high+.191*(1.-facing))*(.56+.44*visibility);
 color=mix(color,skyGlass,reflection);
 color+=vec3(.133,.178,.174)*glaze*fleck*(.44+.56*visibility);
 // Compress highlights before writing to the 8-bit scene buffer, leaving
 // room for the narrow reflection on the sunward edge of raised metal.
 color*=1.-.14*birdseye()*max(0.,N.y);
 float chased=.45+.21*cuts+.34*smoothstep(.32,.68,sweep+dry*detail);
 float sparkle=glint*(.035+.213*gold+.244*glaze)*visibility;
 color+=gold*vec3(.278,.171,.067)*chased*(.21+.215*high+1.12*beam+.27*shaft);
 color+=vec3(.981,.871,.645)*(rim*.216*key+sparkle+.144*lantern);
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
 gl_FragColor=vec4(air(color,world,sweep,shaft),1.);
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
 // Glints travel along a fixed current. Fade subpixel flashes at scale.
 float seaSpan=shore*shore*16.;
 float shelf=exp(-seaSpan*.53);
 float eddies=wash(q*.415+vec2(time*.013,0.));
 vec2 flow=vec2(.91*q.x-.42*q.y,.42*q.x+.91*q.y);
 vec2 chop=vec2(4.3,9.3)*flow+vec2(.52,-.96)*time+2.9*eddies;
 float glint=smoothstep(.66,.93,wash(chop)+.14*(eddies-.5));
 float light=glint*smoothstep(.42,.76,broad)*smoothstep(.12,1.8,seaSpan);
 blue=mix(blue*.51,vec3(.155,.265,.321),exp(-seaSpan*.151)*(.48+.42*broad));
 blue+=vec3(.072,.148,.137)*shelf*(.37+.71*eddies);
 float crest=exp(-seaSpan*3.1)*smoothstep(.28,.62,brush(q*.88));
 blue+=vec3(.083,.121,.113)*crest*smoothstep(.26,.86,eddies);
 float chartView=smoothstep(11200.,24800.,cameraPosition.y);
 blue+=vec3(.268,.317,.302)*light*(1.-.53*chartView);
 float veil=smoothstep(.513,.866,brush(q*.105+1.66*broad));
 return blue+vec3(.069,.076,.085)*veil+vec3(.017,.015,.013)*chartView;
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
 // At a shallow angle a wave covers many pixels across the channel.
 // Break long specular streaks into short facets where boats pass the quay.
 if(d<93.){
   float nearBank=(1.-smoothstep(42.,93.,d))*(1.-smoothstep(.2,.72,-ray.y));
   float crossWave=brush((p-current*.51)*vec2(1.48,1.05)+vec2(1.61*h,wave));
   wave=mix(wave,crossWave,.48*nearBank);
   chop=mix(chop,crossWave,.25*nearBank);
 }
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
      finishArt: finishSheet,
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
      finish.uniforms.roughness = { value: material.roughness ?? 1 }
      // Luminous glass can share a wet surface's roughness. Keep lamp
      // paint out of the animated streams and their shadow layer.
      if (material.roughness < 0.55 && material.metalness < 0.05 && !material.emissive?.getHex())
        finish.defines.AERATED = 1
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
