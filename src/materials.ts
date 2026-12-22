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
) {
  const material = new T.ShaderMaterial({
    lights: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      meters: { value: meters },
      pigmentMap: { value: pigmentMap },
      field: { value: field },
    },
    vertexColors: true,
    side: T.DoubleSide,
    vertexShader: `
   #include <common>
   #include <shadowmap_pars_vertex>
   uniform float meters;
   varying vec3 world,base,norm;
   void main(){
     vec4 v=modelMatrix*vec4(position,1.);
     world=v.xyz/meters; base=color.rgb;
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
   uniform bool receiveShadow;
   #include <shadowmask_pars_fragment>
   varying vec3 base,norm;
// The nonuniform grid gives the center of the sculpt the finest brush width.
// R = exposed rock and stream bed, G = etched relief, B = canopy density.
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
  vec3 current = vec3(.166,.251,.259)*(.92+.12*sun+.13*wash)*(.68+.32*shadow);
  return mix(col,current,river*.88);
}


   void main(){
    vec3 n=normalize(norm);
    vec3 data=texture2D(field,atlasUV()).rgb;
    float shadow=getShadowMask();
    vec3 color=pigmentLand(base,n,data,shadow);
    float h=fbm(world.xz*.08);
    float veil=smoothstep(.57,.84,h+.07*fbm(world.xz*.26+3.));
    color=mix(color,vec3(.56,.64,.71),veil*.22);
    float haze=smoothstep(105.,446.,distance(cameraPosition,world*meters))*(1.-smoothstep(230.,620.,cameraPosition.y));
    color=mix(color,vec3(.674,.80,.85),.95*haze);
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
