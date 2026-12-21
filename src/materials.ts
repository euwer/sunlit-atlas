import * as T from 'three'

// All lighting is in world space. The static field stores sqrt(distance to
// land / 16), terrain visibility to the sun, and height / 10 in RGB.
const shared = `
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
   float n=fbm(p*.16+34.);
   float shelf=d*(.65+.95*n);
   vec3 deep=vec3(.044,.145,.207);
   vec3 shallows=vec3(.078,.39,.45);
   vec3 col=mix(deep,shallows,.16+.78*exp(-shelf*.14));
   col+=vec3(.17,.29,.26)*exp(-shelf*.67);
   float cloud=fbm(p*.052+n*.71);
   col+=vec3(.055,.105,.114)*(cloud-.36)*1.7;
   vec2 current=vec2(p.x*.91,p.y*5.2+n*9.);
   float ripple=fbm(current);
   float sparkle=smoothstep(.71,.91,ripple);
   col+=vec3(.55,.78,.8)*((ripple-.47)*.105+sparkle*.38);
   // Broken depth contours and sunlit surf.
   float line=abs(fract(d*.72+.14*n)-.5);
   float band=1.-smoothstep(.012,.012+max(.015,fwidth(d)*.8),line);
   col+=vec3(.32,.54,.5)*band*exp(-d*.42)*.24;
   col+=vec3(.43,.48,.41)*exp(-d*6.)*(.56+.48*ripple);
   col*=.68+.32*data.g;
   float fine=hash(gl_FragCoord.xy)-.5;
   gl_FragColor=vec4(col+fine*.022,1.);
  }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(800, 800), material)
  mesh.rotation.x = -Math.PI / 2
  return mesh
}
export function paintLand(group: T.Object3D, field: T.Texture) {
  const material = new T.ShaderMaterial({
    lights: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.lights), field: { value: field } },
    vertexColors: true,
    side: T.DoubleSide,
    vertexShader: `
   #include <common>
   #include <shadowmap_pars_vertex>
   varying vec3 world,base,norm;
   void main(){
     vec4 v=modelMatrix*vec4(position,1.);
     world=v.xyz; base=color.rgb;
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
   uniform bool receiveShadow;
   #include <shadowmask_pars_fragment>
   varying vec3 base,norm;
   void main(){
    vec3 n=normalize(norm);
    float visibility=texture2D(field,atlasUV()).g*getShadowMask();
    float sun=max(0.,dot(n,normalize(vec3(-.94,1.,-.53))));
    float micro=fbm(world.xz*1.41+world.y*.68);
    float grain=noise(world.xz*10.);
    vec3 ambient=vec3(.41,.49,.59)*(.65+.35*n.y);
    vec3 light=vec3(1.24,1.09,.86)*sun*visibility;
    vec3 c=base*(ambient+light)*(.62+.38*visibility);
    c*=.98+.37*(micro-.44)+.12*(grain-.5);
    c+=vec3(.018,.035,.057)*max(0.,1.-sun*1.24);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
   }`,
  })
  group.traverse((o) => {
    if (o instanceof T.Mesh && o.geometry.hasAttribute('color')) {
      o.material = material
      o.receiveShadow = true
    }
  })
}
