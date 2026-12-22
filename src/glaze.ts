import * as T from 'three'

// The district shaders paint directly into the display palette. The alpha
// channel carries water ripples to this pass and is opaque on solid surfaces.
export function makeGlaze(renderer: T.WebGLRenderer) {
  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const device = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
  const software = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i.test(device)
  const size = new T.Vector2()
  const buffer = new T.WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapNearestFilter,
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
        district: { value: 1 },
        aerial: { value: 0 },
        coverage: { value: false },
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
   uniform float district, aerial;
   uniform bool coverage;
   uniform mat4 lens;
   uniform vec3 up;
   float hash(vec2 p){
     vec3 k=fract(vec3(p.xyx)*.1031);
     k+=dot(k,k.yzx+33.33);
     return fract((k.x+k.y)*k.z);
   }
   float distanceAt(float sampleZ){
     float z=sampleZ*2.-1.;
     return lens[3][2]/(z+lens[2][2]);
   }
   // March the reflected ray through this frame's depth, taking short steps
   // along hulls and progressively longer steps toward distant banks.
   vec3 reflection(vec3 col,float ripple,float range){
     vec2 focal=vec2(lens[0][0],lens[1][1]);
     float distant=smoothstep(130.,328.,range);
     vec3 origin=vec3((coord*2.-1.)/focal,-1.)*range;
     vec3 ray=reflect(normalize(origin),up);
     float reach=.24;
     vec2 scatter=vec2(ripple-.405,ripple-.432)*.048;
     for(int i=0;i<11;i++){
       vec3 q=origin+ray*reach;
       vec2 uv=.5-.5*q.xy*focal/q.z+scatter*min(1.,.52*reach);
       if(q.z>=0. || any(greaterThan(abs(uv-.5),vec2(.5))))break;
       float gap=-q.z-distanceAt(textureLod(sceneDepth,uv,0.).r);
       if(gap>0. && gap<.42*reach+.29){
          vec4 hit=textureLod(sceneColor,uv,1.);
          if(hit.a>.82){
            float strength=(.53-.36*abs(dot(ray,up)))*(1.-smoothstep(6.,62.,reach));
            float foam=(1.-smoothstep(.2,1.79,reach))*smoothstep(.36,.525,ripple);
            vec3 tint=hit.rgb*vec3(.69,.86,.96)+vec3(.004,.032,.048);
            col=mix(col,tint,strength*(1.-distant));
            col+=vec3(.248,.314,.298)*foam*(1.-distant);
            break;
          }
       }
       reach=reach*1.638+.09;
     }
     return col;
   }
   float value(vec3 rgb){return dot(rgb,vec3(.27,.60,.13));}
   vec3 sampleAt(vec2 uv){return textureLod(sceneColor,uv,0.).rgb;}

   // Estimate contact at creases from paired depth samples. A tilted flat
   // wall has opposing depth changes and contributes no darkening.
   float crease(vec2 stepUV,float centerZ,float radius){
      float a=centerZ-distanceAt(textureLod(sceneDepth,coord+stepUV,0.).x);
      float b=centerZ-distanceAt(textureLod(sceneDepth,coord-stepUV,0.).x);
      vec2 t=vec2(a,b)/radius;
      vec2 w=1.-smoothstep(vec2(.8),vec2(4.),abs(t));
      return clamp(dot(clamp(t,vec2(-1.),vec2(1.)),w)-.048,0.,1.);
   }
   // Pull paint along the local contour. Reject strokes that would carry a
   // neighboring roof's pigment across the ridge, even at equal brightness.
   vec4 stroke(vec3 c,vec3 other){
     vec3 difference=other-c;
     float w=1./(1.+34.*dot(difference,difference));
     return vec4(other,1.)*w;
   }

   // The map's marks are already painted into the relief. Preserve the
   // central texel and bring out shading at two scales. Limit the gain on
   // abrupt changes so shorelines don't acquire a bright fringe.
   vec3 landscape(vec3 c,float narrow,float broad){
     vec3 soft=textureLod(sceneColor,coord,1.).rgb;
     float key=value(c);
     float detail=clamp(key-narrow,-.06,.06)*.48+clamp(narrow-broad,-.086,.086)*.28;
     float edge=smoothstep(.04,.132,abs(key-narrow));
     c=mix(c,soft,(coverage ? .21 : .50)*edge)+detail*(1.-edge);
     c+=vec3(.009,.01,.021)*(1.-smoothstep(.03,.24,key));
     return c;
   }

   void main(){
     ivec2 center=ivec2(gl_FragCoord.xy);
     vec4 raw=texelFetch(sceneColor,center,0);
     // These two scales supply both architectural glow and hill shading.
     float nearLight=value(textureLod(sceneColor,coord,2.).rgb);
     float illumination=value(textureLod(sceneColor,coord,4.).rgb);
     vec3 terrain=vec3(0.);
     if(aerial>0.){
       terrain=landscape(raw.rgb,nearLight,illumination);
       // The uniform blend has reached its endpoint. No depth, reflection
       // or directional strokes remain visible at this scale.
       if(aerial>=1.){
         gl_FragColor=vec4(terrain,1.);
         return;
       }
     }
     float range=distanceAt(texelFetch(sceneDepth,center,0).r);
     float close=1.-smoothstep(70.,194.,range);
     float width=clamp(min(size.x,size.y)/850.,.78,1.52);
     vec2 pixel=1./size;
     vec2 xy=gl_FragCoord.xy/width;
     // Stagger the ends of the bristles so neighboring dabs overlap.
     vec2 h=mat2(.86,.51,-.51,.86)*xy;
     h.x+=13.*hash(vec2(floor(h.y/2.5),12.));
     float dab=hash(floor(h/vec2(8.,2.5)))-.5;
     float tooth=hash(floor(h/vec2(3.,1.4)))-.5;
     vec2 p=coord+pixel*width*(dab*.28+tooth*.10)*vec2(.58,.8);
     vec3 c=raw.rgb;
     ivec2 lo=max(center-ivec2(1),ivec2(0)),hi=min(center+ivec2(1),ivec2(size)-1);
     vec3 ne=texelFetch(sceneColor,hi,0).rgb,sw=texelFetch(sceneColor,lo,0).rgb;
     vec3 nw=texelFetch(sceneColor,ivec2(lo.x,hi.y),0).rgb;
     vec3 se=texelFetch(sceneColor,ivec2(hi.x,lo.y),0).rgb;
     vec2 normal=.5*vec2(value(ne+se-sw-nw),value(ne+nw-sw-se));
     float edge=smoothstep(.018,.19,length(normal));
     vec2 tangent=vec2(-normal.y,normal.x);
     // Keep the brush angle stable in flat areas. Along ridges, follow
     // their slope and shorten the stroke to retain delicate highlights.
     vec2 slant=vec2(.86,-.51+dab*.75);
     if(dot(slant,tangent)<0.)tangent=-tangent;
     vec2 axis=mix(slant,tangent*inversesqrt(dot(normal,normal)+.0001),edge);
     vec2 stepUV=axis*pixel*mix(width*(2.23+dab),.82,edge);
     vec3 left=sampleAt(p-stepUV),right=sampleAt(p+stepUV);
     vec4 ink=stroke(c,left)+stroke(c,right);
     vec3 col=(1.28*c+ink.rgb)/(1.28+ink.a);
     // Resolve thin edge coverage along the luminance tangent.
     if(!coverage){
       float crest=abs(value(c-.25*(ne+sw+nw+se)));
       float tip=smoothstep(.036,.16,crest);
       col=mix(col,.5*(left+right),.41*edge+.13*tip);
       col=mix(col,.25*(ne+sw+nw+se),.127*tip);
     }
     if(raw.a<.722 && range<328.){
       col=reflection(col,raw.a,range);
       vec3 tint=mix(vec3(.79,.88,.86),vec3(1.,.992,.94),smoothstep(.24,.81,value(col)));
       col*=mix(tint,vec3(1.),smoothstep(130.,328.,range));
     }

     // The scene shaders already supply display-referred colors. Shape
     // contrast with distance and cool the hazy middle planes together.
     if(range<480.&&raw.a>.82&&district>.01){
       float scale=clamp(.0048*size.y,2.4,9.);
       vec2 st=pixel*scale;
       float extent=max(.14,range*scale*2./(size.y*lens[1][1]));
       float under=crease(vec2(st.x,0.),range,extent)+crease(vec2(0.,st.y),range,extent);
       under+=crease(st*1.35,range,extent*1.9)+crease(st*vec2(-1.35,1.35),range,extent*1.9);
       col*=1.-vec3(.071,.077,.064)*under*district*(1.-smoothstep(205.,480.,range));
     }
     vec3 pool=textureLod(sceneColor,p,2.4).rgb;
     float aura=smoothstep(.15,.43,pool.b-pool.r)*smoothstep(.38,.78,pool.b);
     col+=vec3(.043,.194,.3)*aura*district;
     float key=value(col);
     float sky=smoothstep(720.,1600.,range);
     float haze=(1.-close)*(1.-sky)*district;
     float shade=1.-smoothstep(.20,.62,key);
     col=mix(vec3(key),col,1.-.083*close-.038*haze-.069*sky*district);
     col=mix(col,vec3(.25,.414,.55),.026*haze);
     float warm=smoothstep(-.165,.046,c.r-c.b);
     col+=mix(vec3(-.002,.001,-.017),vec3(.053,.013,-.047),warm)*close*shade;
     col+=vec3(.002,.003,-.008)*haze*shade;
     // Model a narrow, warm glancing light falling across a dark silhouette.
     float glint=max(0.,nearLight-key)*smoothstep(.40,.81,nearLight);
     float glow=max(0.,illumination-key)*smoothstep(.38,.82,illumination);
     col+=vec3(1.,.79,.57)*(.116*glint+.196*glow);
     float relief=clamp(key-nearLight,-.123,.203);
     col+=vec3(1.,.9,.85)*relief*(.06+.203*close+.15*dab);
     col+=(key-.41)*(.11*close+.075*(1.-sky));
     // Shade stays legible below the eaves. Keep the warm ivory lift on
     // sunlit masonry and leave the cloud highlights at sky exposure.
     col+=vec3(.052,.031,.002)*smoothstep(.414,.77,key)*(1.-sky);
     col+=vec3(.014,.014,-.014)*(1.-sky)*shade;
     float corners=dot(coord-.5,coord-.5);
     col*=1.-.127*close*smoothstep(.13,.5,corners);
     // Gentle shoulder on bright ivory, retaining blue in lit cloud banks.
     vec3 over=max(vec3(0.),col-.79);
     col-=over*over/(over+.49);
     col+=vec3(.023,.024,.033)*(1.-smoothstep(.046,.278,key));
     col+=(hash(gl_FragCoord.xy)-.5)*.005;
     gl_FragColor=vec4(mix(col,terrain,aerial),1.);
   }`,
    }),
  )
  quad.frustumCulled = false
  return function render(scene: T.Scene, eye: T.Camera) {
    renderer.getDrawingBufferSize(size)
    // Reserve hardware edge samples for 1x displays at modest sizes. On
    // dense displays resolve edges in the stroke pass to bound GPU memory.
    if (buffer.width !== size.x || buffer.height !== size.y) {
      buffer.samples =
        !software && renderer.getPixelRatio() < 1.4 && size.x * size.y <= 2000000
          ? Math.min(renderer.capabilities.maxSamples, 4)
          : 0
      buffer.setSize(size.x, size.y)
      quad.material.uniforms.coverage.value = buffer.samples > 0
    }
    quad.material.uniforms.district.value = 1 - T.MathUtils.smoothstep(eye.position.y, 136, 420)
    // Make the crossover independent of input, frame rate and canvas size.
    quad.material.uniforms.aerial.value = T.MathUtils.smoothstep(eye.position.y, 900, 4900)
    renderer.setRenderTarget(buffer)
    renderer.render(scene, eye)
    projection.copy(eye.projectionMatrix)
    up.set(0, 1, 0).transformDirection(eye.matrixWorldInverse)
    renderer.setRenderTarget(null)
    renderer.render(quad, camera)
  }
}
