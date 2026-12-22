import * as T from 'three'

// The district shaders paint directly into the display palette. The alpha
// channel carries water ripples to this pass and is opaque on solid surfaces.
export function makeGlaze(renderer: T.WebGLRenderer) {
  const size = new T.Vector2()
  const buffer = new T.WebGLRenderTarget(1, 1, {
    samples: 0,
    depthTexture: new T.DepthTexture(1, 1),
  })
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const projection = new T.Matrix4()
  const up = new T.Vector3()
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: {
        sceneColor: { value: buffer.texture },
        sceneDepth: { value: buffer.depthTexture },
        size: { value: size },
        lens: { value: projection },
        up: { value: up },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
   varying vec2 coord;
   uniform sampler2D sceneColor,sceneDepth;
   uniform vec2 size;
   uniform mat4 lens;
   uniform vec3 up;
   float hash(vec2 p){
     vec3 k=fract(vec3(p.xyx)*.1031);
     k+=dot(k,k.yzx+33.33);
     return fract((k.x+k.y)*k.z);
   }
   float depth(vec2 uv){
     float z=texture2D(sceneDepth,uv).r*2.-1.;
     return lens[3][2]/(z+lens[2][2]);
   }
   // March the reflected ray through this frame's depth, taking short steps
   // along hulls and progressively longer steps toward distant banks.
   vec3 reflection(vec3 col,float ripple){
     vec2 focal=vec2(lens[0][0],lens[1][1]);
     float range=depth(coord);
     float distant=smoothstep(130.,328.,range);
     if(distant>=1.)return col;
     vec3 origin=vec3((coord*2.-1.)/focal,-1.)*range;
     vec3 ray=reflect(normalize(origin),up);
     float reach=.24;
     vec2 scatter=vec2(ripple-.405,ripple-.432)*.048;
     for(int i=0;i<14;i++){
       vec3 q=origin+ray*reach;
       vec2 uv=.5-.5*q.xy*focal/q.z+scatter*min(1.,.52*reach);
       if(q.z>=0. || any(greaterThan(abs(uv-.5),vec2(.5))))break;
       float gap=-q.z-depth(uv);
       if(gap>0. && gap<.42*reach+.29){
          vec4 hit=texture2D(sceneColor,uv);
          if(hit.a>.82){
            float strength=(.53-.36*abs(dot(ray,up)))*(1.-smoothstep(6.,62.,reach));
            float foam=(1.-smoothstep(.2,1.79,reach))*smoothstep(.36,.525,ripple);
            vec3 tint=hit.rgb*vec3(.69,.86,.96)+vec3(.004,.032,.048);
            col=mix(col,tint,strength*(1.-distant));
            col+=vec3(.248,.314,.298)*foam*(1.-distant);
            break;
          }
       }
       reach=reach*1.48+.083;
     }
     return col;
   }
   // Weight short, directional strokes by local contrast so the brush
   // follows the light side of a contour without blurring the other side.
   vec4 paint(vec3 c,vec3 x,vec3 y,vec3 z){
     vec3 avg=.25*(c+x+y+z);
     vec3 variance=abs(.25*(c*c+x*x+y*y+z*z)-avg*avg);
     float weight=1./(1.+284.*dot(variance,vec3(1.)));
     return vec4(avg,1.)*weight;
   }
   void main(){
     vec2 pix=coord*size;
     float fiber=hash(floor(vec2(pix.x+pix.y*.38,pix.y-pix.x*.38)/vec2(6.,2.)));
     float grain=hash(pix);
     float angle=-.67+.34*sin(pix.y*.032+pix.x*.027)+fiber*.56;
     vec2 dir=vec2(cos(angle),sin(angle));
     float width=clamp(size.y/840.,.82,1.56);
     vec2 a=dir*(1.59+.42*grain)*width/size;
     vec2 b=vec2(-dir.y,dir.x)*width*1.12/size;
     vec2 p=coord+a*(fiber-.5)*.24+b*(grain-.5)*.33;
     vec4 raw=texture2D(sceneColor,p);
     vec3 c=raw.rgb;
     vec3 l=texture2D(sceneColor,p-a).rgb,r=texture2D(sceneColor,p+a).rgb;
     vec3 t=texture2D(sceneColor,p+b).rgb,d=texture2D(sceneColor,p-b).rgb;
     vec4 ink=paint(c,l,t,texture2D(sceneColor,p-a+b).rgb)
             +paint(c,r,t,texture2D(sceneColor,p+a+b).rgb)
             +paint(c,l,d,texture2D(sceneColor,p-a-b).rgb)
             +paint(c,r,d,texture2D(sceneColor,p+a-b).rgb);
     vec3 col=mix(c,ink.rgb/ink.a,.57);
     if(raw.a<.722)col=reflection(col,raw.a);
     float value=dot(col,vec3(.3,.55,.15));
     col+=vec3(1.,.956,.831)*max(0.,value-.679)*.198;
     col=(col-vec3(.34))*vec3(1.093,1.067,1.046)+vec3(.348,.335,.329);
     col+=(grain-.5)*.019+(fiber-.5)*.023;
     gl_FragColor=vec4(col,1.);
   }`,
    }),
  )
  quad.frustumCulled = false
  return function render(scene: T.Scene, eye: T.Camera) {
    renderer.getDrawingBufferSize(size)
    buffer.setSize(size.x, size.y)
    renderer.setRenderTarget(buffer)
    renderer.render(scene, eye)
    projection.copy(eye.projectionMatrix)
    up.set(0, 1, 0).transformDirection(eye.matrixWorldInverse)
    renderer.setRenderTarget(null)
    renderer.render(quad, camera)
  }
}
