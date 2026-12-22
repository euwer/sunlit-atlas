import * as T from 'three'

// The district shaders paint directly into the display palette. The alpha
// channel carries water ripples below .74 and lamp coverage in sheltered
// districts between .78 and .95. Daylight surfaces use the full value.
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
            float strength=(.48-.31*abs(dot(ray,up)))*(1.-smoothstep(6.,58.,reach));
            strength*=smoothstep(.82,.98,hit.a)*(1.-smoothstep(.23,.48,gap/(reach+.64)));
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
     vec4 narrow=textureLod(sceneColor,coord,2.);
     vec3 pool=narrow.rgb;
     float nearLight=value(pool);
     vec4 broad=textureLod(sceneColor,coord,4.);
     vec3 field=broad.rgb;
     float illumination=value(field);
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
     vec2 pixel=1./size;
     vec3 c=raw.rgb;
     // Resolve stair steps along the contour in a symmetric footprint.
     // Flat stone and sky keep their original, world-space brushwork.
     ivec2 lo=max(center-ivec2(1),ivec2(0)),hi=min(center+ivec2(1),ivec2(size)-1);
     vec3 ne=texelFetch(sceneColor,hi,0).rgb,sw=texelFetch(sceneColor,lo,0).rgb;
     vec3 nw=texelFetch(sceneColor,ivec2(lo.x,hi.y),0).rgb;
     vec3 se=texelFetch(sceneColor,ivec2(hi.x,lo.y),0).rgb;
     vec2 gradient=.5*vec2(value(ne+se-sw-nw),value(ne+nw-sw-se));
     float power=dot(gradient,gradient);
     vec2 axis=vec2(-gradient.y,gradient.x)*inversesqrt(power+.002);
     vec2 stepUV=axis*pixel*.90;
     vec3 centerLine=.5*(sampleAt(coord-stepUV)+sampleAt(coord+stepUV));
     vec3 neighborhood=.25*(ne+sw+nw+se);
     float crest=abs(value(c-neighborhood));
     float edge=smoothstep(.0012,.035,power);
     float tip=smoothstep(.053,.21,crest);
     vec3 col=mix(c,centerLine,(coverage ? .134 : .57)*edge);
     col=mix(col,neighborhood,(coverage ? .039 : .211-.042*close)*tip);
     // Restrict isolated, nearly white glints against dark trim. Connected
     // highlights and saturated light retain their original intensity.
     float surround=value(max(max(ne,nw),max(se,sw)));
     float pin=smoothstep(.24,.55,min(c.r,min(c.g,c.b))-surround);
     col*=1.-.29*pin*(1.-smoothstep(.24,.51,nearLight))*district;
     if(raw.a<.722 && range<328.){
       col=reflection(col,raw.a,range);
       vec3 tint=mix(vec3(.846,.919,.966),vec3(1.,.995,.968),smoothstep(.24,.81,value(col)));
       col*=mix(tint,vec3(1.),smoothstep(130.,328.,range));
     }

     // Shade the inside of a join. Use a short footprint so the effect
     // dies away before individual ledges are thinner than a pixel.
     if(range<270.&&raw.a>.82&&district>0.){
       float scale=clamp(.004*size.y,2.,7.);
       vec2 st=pixel*scale;
       float extent=max(.14,range*scale*2./(size.y*lens[1][1]));
       float under=crease(vec2(st.x,0.),range,extent)+crease(vec2(0.,st.y),range,extent);
       col*=1.-vec3(.034,.031,.026)*under*district*(1.-smoothstep(90.,270.,range));
     }

     // Two soft footprints contain the fraction of light-emitting paint.
     // Reflect its actual hue into nearby dark surfaces. A bright sky or
     // a whitewashed wall alone cannot trigger the effect.
     float sheltered=smoothstep(.751,.779,raw.a)*(1.-smoothstep(.946,.99,raw.a))
                    *(1.-smoothstep(248.,362.,range))*district;
     vec3 interior=col;
     if(sheltered>0.){
       vec2 lamps=clamp((vec2(240.)-255.*vec2(narrow.a,broad.a))/40.,0.,1.);
       lamps*=smoothstep(vec2(.205),vec2(.52),vec2(max(max(pool.r,pool.g),pool.b),
                                                       max(max(field.r,field.g),field.b)));
       vec3 spill=pool*lamps.x*.323+field*lamps.y*.48;
       interior+=spill*smoothstep(.795,.94,raw.a)*(1.-smoothstep(.14,.66,value(col)));
       interior+=vec3(.008,.004,.014)*(1.-smoothstep(.048,.22,value(col)));
       interior*=1.-.19*smoothstep(.19,.5,dot(coord-.5,coord-.5));
     }
     // Collect light from broad, bright patches. Confine the blue spill
     // to luminous details on solid surfaces, away from sky and water.
     float sky=smoothstep(720.,1600.,range);
     float land=(1.-sky)*district;
     // Recesses catch the light of nearby facades. Fade this in with
     // distance so a row of windows reads as one shaded plane. Keep
     // the dark trim on isolated foreground silhouettes.
     float solid=land*smoothstep(.72,.97,raw.a);
     float bank=solid*smoothstep(54.,208.,range);
     float indirect=clamp(.68*nearLight+.32*illumination-value(col),0.,.29);
     col+=vec3(.216,.242,.234)*bank*indirect;
     // Only saturated cyan sources scatter light into adjacent pigment.
     // The blue component of natural wall shade stays on its own plane.
     float cyan=min(pool.b-pool.r,pool.g-pool.r);
     float aura=smoothstep(.215,.47,cyan)*smoothstep(.496,.793,pool.b);
     col+=vec3(.056,.156,.217)*aura*solid;
     float key=value(col);
     float shade=1.-smoothstep(.16,.54,key);
     float sun=smoothstep(.44,.81,key);
     float glint=max(0.,nearLight-key)*smoothstep(.5,.84,nearLight);
     float glow=max(0.,illumination-key)*smoothstep(.38,.8,illumination);
     col=mix(vec3(key),col,1.-.065*close-.067*sky*district);
     col+=vec3(.029,.013,-.012)*land*(1.-shade);
     col+=vec3(1.,.886,.725)*(.047*glint+.081*glow);
     col+=(key-.38)*(.081*close+.014*land);
     col+=vec3(.037,.028,.004)*sun*land;
     col+=vec3(.016,.01,.003)*shade*close;
     vec2 delta=coord-.5;
     col*=1.-.112*close*smoothstep(.13,.5,dot(delta,delta));
     vec3 over=max(vec3(0.),col-.82);
     col-=over*over/(over+.45);
     col+=vec3(.013,.014,.024)*(1.-smoothstep(.036,.265,key));
     gl_FragColor=vec4(mix(mix(col,interior,sheltered),terrain,aerial),1.);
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
