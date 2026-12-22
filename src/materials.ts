import * as T from 'three'

// All lighting is in world space. The static field stores sqrt(distance to
// land / 16), terrain visibility to the sun, and height / 10 in RGB.
export const shared = `
uniform sampler2D field;
varying vec3 world;
vec2 atlasUV(){return vec2(world.x/200.+.5,.5-world.z/110.);}
float hash(vec2 p){
 vec3 p3=fract(vec3(p.xyx)*.1031);
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
float fbm(vec2 p){
 mat2 m=mat2(1.63,1.24,-1.24,1.63);
 float f=.5*noise(p);p=m*p; f+=.25*noise(p);p=m*p;f+=.125*noise(p);p=m*p;return f+.0625*noise(p);
}
`
export function ocean(field: T.Texture) {
  const material = new T.ShaderMaterial({
    uniforms: { field: { value: field } },
    vertexShader: `varying vec3 world;
  void main(){vec4 v=modelMatrix*vec4(position,1.);world=v.xyz;gl_Position=projectionMatrix*viewMatrix*v;}`,
    fragmentShader:
      shared +
      `
  void main(){
   vec2 p=world.xz;
   vec2 uv=atlasUV();
   vec3 data=texture2D(field,uv).rgb;
   float border=max(abs(world.x)-100.,abs(world.z)-55.);
   data=mix(data,vec3(1.,1.,0.),smoothstep(0.,11.,border));
   float d=data.r*data.r*16.;

   vec2 gust = vec2(fbm(.044*p+9.),fbm(.065*p+74.));
   float roll=fbm(p*.067+gust*2.35);
   float tide=fbm(p*.55+gust*7.);
   float rim=d*(.37+1.42*roll);
   vec3 col=mix(vec3(.073,.099,.117),vec3(.18,.265,.31),exp(-rim*.107));
   col+=vec3(.052,.069,.079)*(roll-.41)*2.1;
   col+=vec3(.033,.055,.062)*(tide-.43);
   // Coastal caustics break into fragments where the shelf is shallow.
   col+=vec3(.035,.081,.087)*exp(-rim*.58)*(.16+.96*tide);
   col+=vec3(.044,.071,.104)*exp(-rim*4.)*(.06+.7*roll);
   float fog=smoothstep(.37,.84,roll+.19*(tide-.5));
   float cover=smoothstep(.11,.87,gust.x+(tide-.48)*.35);
   col=mix(col,vec3(.6,.68,.71),fog*cover*.32);
   float ripple=fbm(vec2(p.x*3.,p.y*9.)+gust*6.);
   float fleck=smoothstep(.75,.92,ripple);
   col+=vec3(.23,.29,.31)*(fleck+.16*(ripple-.47));
   col*=.9+.10*data.g;
   float fine=hash(gl_FragCoord.xy)-.5;
   gl_FragColor=vec4(col+fine*.017,1.);
  }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(800, 800), material)
  mesh.rotation.x = -Math.PI / 2
  return mesh
}
export function paintLand(
  group: T.Object3D,
  field: T.Texture,
  pigmentMap: T.Texture | null,
  meters = 1,
  origin?: [number, number],
  inset?: number,
  biomes: T.Texture | null = null,
) {
  const material = new T.ShaderMaterial({
    lights: true,
    defines: origin ? { REGIONAL: 1 } : {},
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      extent: { value: new T.Vector2((inset || 0) * 100, (inset || 0) * 55) },
      meters: { value: meters },
      offset: { value: new T.Vector2(...(origin || [0, 0])) },
      pigmentMap: { value: pigmentMap },
      biomeField: { value: biomes },
      field: { value: field },
    },
    vertexColors: true,
    side: T.DoubleSide,
    vertexShader: `
   #include <common>
   #include <shadowmap_pars_vertex>
   uniform float meters;
   uniform vec2 offset,extent;
   varying vec3 world,base,norm;
   void main(){
     vec4 v=modelMatrix*vec4(position,1.);
     #ifdef REGIONAL
     // Scale the atlas' exaggerated heights above the local water datum.
     // Subtracting a distance squared would cut a rectangular sea through
     // the mainland at the edge of the inset survey.
     vec2 outside = max(abs(v.xz)-extent,vec2(0.));
     float reliefScale = smoothstep(0.,560.,length(outside)) *
                         (1.-smoothstep(220.,3100.,cameraPosition.y));
     float datum = max(v.y,18.);
     v.y = mix(v.y,18.+(datum-18.)*.104,reliefScale*step(18.,v.y));
     #endif
     world=v.xyz/meters+vec3(offset.x,0.,-offset.y); base=color.rgb;
     vec3 transformedNormal=normalMatrix*normal;
     norm=transformDirectionByInverseViewMatrix(transformedNormal,viewMatrix);
     vec4 worldPosition=v;
     #include <shadowmap_vertex>
     gl_Position=projectionMatrix*viewMatrix*v;
   }`,
    fragmentShader:
      shared +
      `
   #include <common>
   #include <shadowmap_pars_fragment>
   uniform float meters;
   uniform vec2 offset,extent;
   uniform bool receiveShadow;
   #include <shadowmask_pars_fragment>
   varying vec3 base,norm;
// The nonuniform grid gives the center of the sculpt the finest brush width.
// R = exposed rock and stream bed, G = etched relief, B = canopy density.
#ifdef REGIONAL
// Place after shared. A null sampler falls back to mesh color with gentle light.
uniform sampler2D pigmentMap;
uniform sampler2D biomeField;
vec3 pigmentLand(vec3 baseLinear, vec3 normalWorld, vec3 fieldData, float shadow) {
  vec3 dye = pow(max(baseLinear,vec3(.0001)),vec3(.4545));
  vec3 stroke = texture2D(pigmentMap,atlasUV()).rgb;
  float sun = dot(normalWorld,normalize(vec3(-.84,.93,-.7)));
  if(textureSize(pigmentMap,0).x<2) return dye*(.79+.26*sun)*(.5+.5*shadow);
  float relief = (stroke.g-.51)*2.09;
  float stone = smoothstep(.40,.96,stroke.r);
  float wet = 1.-smoothstep(.078,.315,stroke.r);
  float sand = 1.-smoothstep(.07,.478,stroke.b);
  float cold = smoothstep(.505,.85,stroke.b);
  float frost = smoothstep(.74,.988,stroke.b);
  float wash = fbm(.15*world.xz)-.464;
  // Broad washes bind the vertex colors. Strength varies gently with biome.
  float forest = smoothstep(.06,.17,dye.g-dye.r);
  vec3 grass = mix(vec3(.542,.533,.278),vec3(.287,.417,.218),forest);
  grass = mix(grass,vec3(.759,.574,.392),sand);
  grass = mix(grass,vec3(.354,.535,.531),cold);
  vec3 ground = mix(grass,dye,.47-.19*sand);
  vec3 rock = mix(vec3(.478,.408,.342),vec3(.656,.462,.307),sand);
  rock = mix(rock,vec3(.356,.417,.471),cold);
  ground = mix(ground,mix(rock,dye,.27),stone*.93);
  ground = mix(ground,vec3(.62,.672,.699),frost*.84);
  // West-facing ledges catch ochre light, with dim sky in the cuts.
  float light = .978 + (.33-.12*frost)*relief + (.079+.045*stone)*(sun-.64) + .135*wash;
  light *= (.884+.116*fieldData.g)*(.49+.51*shadow);
  vec3 tint = mix(vec3(.062,.04,.019),vec3(.045,.047,.049),frost);
  vec3 col = ground*light + tint*max(relief,0.);
  col += vec3(.015,.033,.049)*max(-relief,0.);
  // On the steep faces exposed seams carry a broken, narrow highlight.
  col += vec3(.051,.047,.036)*stone*smoothstep(.35,.91,relief+.12*wash);
  // A separate data field is independent of the height and slope maps.
  // Canopy extent, signed local light and climate define the regional color.
  if(textureSize(biomeField,0).x>1){
    vec3 coat=texture2D(biomeField,atlasUV()).rgb;
    float marks=coat.g*2.-1.;
    float warm=clamp(2.*coat.b-1.,-1.,1.);
    float woods=smoothstep(.03,.86,coat.r);
    vec3 bark=mix(vec3(.128,.225,.153),vec3(.282,.353,.145),.5+.47*warm);
    vec3 slopeColor=mix(vec3(.225,.247,.328),vec3(.386,.281,.217),.5+.5*warm);
    vec3 grove=mix(bark,vec3(.164,.278,.303),cold);
    vec3 wetBed=vec3(.039,.023,-.01)*warm;
    col=mix(col*(.874+.087*sand)+wetBed,slopeColor*(.97+.19*relief),.29*stone*(1.-frost));
    col=mix(col,grove*(.996+.38*relief),woods*(.72-.33*stone));
    col+=.081*max(0.,-warm)*vec3(-.72,.22,.314)*(1.-frost);
    col+=vec3(.078,.056,.031)*max(0.,warm)*sand;
    col*=1.+(.455+.23*woods)*marks;
    col+=vec3(.025,.038,.063)*max(0.,-marks);
    // Keep snow at the windswept ridge and cool the glacier's underside.
    float lit=smoothstep(-.4,.51,relief+marks*.66);
    vec3 ice=mix(vec3(.182,.254,.323),vec3(.919,.94,.933),lit);
    col=mix(col,ice,frost*.39);
    // Keep a broad band of shade over the high country. Avoid white
    // highlights competing with region labels at the widest framing.
    float chart=smoothstep(7300.,23800.,cameraPosition.y);
    float elevation=smoothstep(.04,.31,fieldData.b);
    vec3 vein=vec3(.183,.216,.233);
    col=mix(col,vein,chart*(.078+.114*elevation+.103*frost));
    col*=1.-chart*(.045+.087*sand);
    // Fine seams cut diagonally across the light on a steep face.
    // Suppress them below screen resolution to keep the image stable.
    vec2 knot=vec2(world.x*.82-world.z*.59,world.y-.17*world.z+.11*world.x);
    float visible=1.-smoothstep(.056,.178,max(length(dFdx(knot)),length(dFdy(knot))));
    float rockShade=visible*stone*(1.-chart);
    if(rockShade>.003){
       float brush=noise(knot*vec2(4.2,1.67)+.69*marks);
       float line=noise(knot*vec2(10.2,3.54)+1.55*brush);
       float etched=smoothstep(.55,.88,line+.24*brush);
       col+=vec3(.085,.078,.066)*(etched-.38)*rockShade;
    }
  }
  vec3 river = mix(vec3(.147,.235,.256),vec3(.26,.401,.469),cold);
  river += vec3(.018,.035,.01)*sand;
  return mix(col,river*(.91+.14*sun+.13*wash)*(.68+.32*shadow),wet*.90);
}

#else
uniform sampler2D pigmentMap;
vec3 pigmentLand(vec3 baseLinear, vec3 normalWorld, vec3 fieldData, float shadow) {
  vec3 dye = pow(max(baseLinear,vec3(.0001)),vec3(.4545));
  float sun = dot(normalWorld,normalize(vec3(-.84,.93,-.7)));
  if(textureSize(pigmentMap,0).x<2) return dye*(.78+.25*sun)*(.55+.45*shadow);
  vec2 chart = vec2(world.x,-world.z);
  vec2 uv = .5 + asinh(chart/21.)/vec2(4.52928389,3.38111822);
  vec3 stroke = texture2D(pigmentMap,uv).rgb;
  float relief = (stroke.g-.51)*2.105;
  float rock = smoothstep(.381,.93,stroke.r);
  float river = 1.-smoothstep(.108,.32,stroke.r);
  float grove = smoothstep(.133,.913,stroke.b);
  float wash = fbm(chart*.18)-.464;
  float blade = fbm(chart*vec2(4.6,8.2)+wash*2.)-.462;
  vec3 grass = mix(vec3(.527,.538,.282),vec3(.206,.334,.193),grove);
  grass += vec3(.061,.039,.017)*wash;
  vec3 chalk = mix(vec3(.58,.483,.367),vec3(.386,.352,.296),grove*.74);
  vec3 bed = mix(grass,chalk,rock);
  // Preserve the sculpt's local color without widening the individual facets.
  bed = mix(bed,dye,.215-.076*rock);
  float light = .975+.348*relief+.051*(sun-.64)+.119*wash+.099*blade;
  light *= (.899+.101*fieldData.g)*(.49+.51*shadow);
  vec3 col = bed*light;
  col += vec3(.021,.036,.054)*max(-relief,0.);
  col += vec3(.063,.056,.045)*rock*max(relief,0.);
  col += vec3(.068,.063,.050)*rock*smoothstep(.35,.91,relief+.21*blade);
  // Use world-space brush marks on cliff faces, where an overhead color
  // field would smear the hillside into a single vertical stripe.
  float exposure=smoothstep(.15,.55,1.-normalWorld.y);
  if(extent.x>0. && exposure>.0){
    vec3 q=world*meters;
    vec2 side=vec2(.82*q.x+.71*q.z,q.y+.12*q.x-.07*q.z);
    float broad=fbm(side*vec2(.087,.043))-.47;
    float strata=fbm(side*vec2(.068,.56)+vec2(.82,1.3)*broad)-.47;
    float crack=abs(fract(side.x*.098+1.6*broad+strata*.41+noise(side*.065))-.5);
    float faceLight=.5+.5*dot(normalWorld,normalize(vec3(-.84,.93,.36)));
    // Break up the sunlit ledges with stretches of dark, wet rock.
    float split=smoothstep(.0,.105,crack)*(1.-smoothstep(.2,.48,strata+broad));
    float dry=smoothstep(.24,8.5,q.y-mix(0.,18.,smoothstep(0.,80.,-q.z))+5.*broad);
    vec3 limestone=mix(vec3(.18,.161,.191),vec3(.636,.543,.389),faceLight);
    limestone*=.76+.26*shadow+.38*broad+.28*strata;
    limestone+=vec3(.107,.086,.055)*smoothstep(.145,.26,strata+.54*broad);
    limestone*=.74+.26*split;
    limestone=mix(limestone*vec3(.56,.62,.72)+vec3(.012,.026,.037),limestone,dry);
    col=mix(col,limestone,exposure*(1.-smoothstep(600.,2200.,cameraPosition.y))*.9);
  }
  vec3 current = vec3(.166,.251,.259)*(.92+.12*sun+.13*wash)*(.68+.32*shadow);
  return mix(col,current,river*.88);
}



#endif
   void main(){
    vec3 n=normalize(norm);
    vec3 data=texture2D(field,atlasUV()).rgb;
    float shadow=getShadowMask();
    vec3 color=pigmentLand(base,n,data,shadow);
    float h=fbm(world.xz*.08);
    float veil=smoothstep(.57,.84,h+.07*fbm(world.xz*.26+3.));
    color=mix(color,vec3(.56,.64,.71),veil*.22);
    // The survey and continent share a physical coastline. Use the same
    // pigments inside the border strip so the separate UV grids never form
    // a visible rectangular edge, even from above.
    if(extent.x>0.){
      vec2 m=(world.xz-vec2(offset.x,-offset.y))*meters;
      vec2 bounds=abs(m)-extent;
      float amount=1.-smoothstep(8.,210.,abs(max(bounds.x,bounds.y)));
      if(amount>0.){
        float join=max(bounds.x,bounds.y);
        float slope=mix(.63,dot(n,normalize(vec3(-.84,.93,-.7))),smoothstep(3.,70.,abs(join)));
        vec3 dye=pow(max(base,vec3(.0001)),vec3(.4545));
        vec3 seam=mix(dye,vec3(.398,.484,.293),.72)*(.83+.23*slope+.21*(fbm(m*.004)-.45));

        color=mix(color,seam,amount);
      }
      // Carry one set of marks across the chart boundary in physical metres.
      float painted=smoothstep(-460.,-64.,max(bounds.x,bounds.y))*(1.-smoothstep(640.,3100.,cameraPosition.y));
      if(painted>0.){
        float grain=fbm(m*.021)-.47;
        vec2 stroke=vec2(m.x+.46*m.y,m.y-.24*m.x)*vec2(.031,.063);
        float grass=fbm(stroke+2.6*grain)-.45;
        float gully=smoothstep(.41,.70,fbm(m*.006+grass*.35)+.34*grain);
        vec3 layer=color*(1.+.39*grain+.21*grass);
        layer=mix(layer,vec3(.118,.202,.162)+.24*grass,.41*gully);
        layer+=vec3(.135,.10,.045)*smoothstep(.18,.48,grain+grass);
        color=mix(color,layer,painted);
      }
    }
    if(extent.x>0.){
      vec3 offsetM=(world-vec3(offset.x,0.,-offset.y))*meters-cameraPosition;
      float span=length(offsetM.xz);
      float gaze=1.-smoothstep(.24,.83,-normalize(offsetM).y);
      float ground=gaze*(1.-smoothstep(200.,3100.,cameraPosition.y));
      float ink=dot(color,vec3(.31,.53,.16));
      float shelf=smoothstep(450.,1850.,span)*ground;
      vec3 cliff=vec3(.62,.95,1.16)*ink+vec3(.038,.044,.068);
      color=mix(color,cliff,shelf*.38);
      float bank=.089*smoothstep(320.,820.,span)+.21*smoothstep(840.,2530.,span);
      color=mix(color,vec3(.335,.578,.722),bank*ground);
      float marine=smoothstep(625.,2350.,span)*(1.-smoothstep(102.,570.,cameraPosition.y));
      color=mix(color,vec3(.701,.819,.852),max(marine*.81,smoothstep(1800.,9500.,span)*.90)*ground);
    }
    gl_FragColor=vec4(color+.011*(hash(gl_FragCoord.xy)-.5),1.);
   }`,
  })
  group.traverse((o) => {
    if (o instanceof T.Mesh && o.geometry.hasAttribute('color')) {
      o.material = material
      o.receiveShadow = true
    }
  })
}
