// Unit sphere, +Z faces the player. Matrices are stored column first.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scale=(a,s)=>a.map(x=>x*s);
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const unit=a=>scale(a,1/(Math.hypot(...a)||1));
const mul=(m,[x,y,z])=>[0,1,2].map(i=>m[i]*x+m[i+3]*y+m[i+6]*z);
const compose=(a,b)=>[0,3,6].flatMap(i=>mul(a,b.slice(i,i+3)));
const identity=[1,0,0,0,1,0,0,0,1],zero=[0,0,0];
function rotate([x,y,z],angle){
  const c=Math.cos(angle),s=Math.sin(angle),d=1-c;
  return [c+x*x*d,y*x*d+z*s,z*x*d-y*s,x*y*d-z*s,c+y*y*d,z*y*d+x*s,x*z*d+y*s,y*z*d-x*s,c+z*z*d];
}
// Clip each seed's tangent plane by the bisectors of nearby sites. Radial projection
// gives a shared geodesic edge on both sides of every fracture, including the poles.
function makeShell(count){
  const seeds=Array.from({length:count},(_,i)=>{
    const y=1-2*(i+.5)/count,a=i*2.39996323,r=Math.sqrt(1-y*y);
    return unit([r*Math.cos(a),y,r*Math.sin(a)].map(x=>x+(Math.random()-.5)*1.9/Math.sqrt(count)))
  });
  return seeds.map(c=>{
    const u=unit(cross(c,Math.abs(c[1])>.8?[1,0,0]:[0,1,0])),v=cross(c,u);
    let ring=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>add(c,add(scale(u,x),scale(v,y))));
    for(const s of seeds){
      if(s===c||dot(s,c)<.50)continue;
      const n=add(c,scale(s,-1)),next=[];
      ring.forEach((a,i)=>{
        const b=ring[(i+1)%ring.length],x=dot(n,a),y=dot(n,b);
        if(x>=0)next.push(a);
        if((x>=0)!==(y>=0))next.push(add(a,scale(add(b,scale(a,-1)),x/(x-y))))
      });
      ring=next
    }
    return {c,ring:ring.map(unit),world:c,damage:0,gap:0,hardness:.8+.4*Math.random(),flight:null,removed:false}
  })
}
function triangles(cells){
  const data=[];
  const put=(p,layer,edge=0)=>data.push(...p,layer,edge);
  // The soft filling remains a continuous, finer mesh after the last tile is gone.
  function point(i,j){
    const a=i*Math.PI/48,b=j*Math.PI/48,r=Math.sin(a);
    return [r*Math.cos(b),Math.cos(a),r*Math.sin(b)]
  }
  for(let i=0;i<48;i++)for(let j=0;j<96;j++){
    const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);
    for(const p of [a,b,c,c,d,a])put(p,0)
  }
  const filling=data.length/5;
  for(const cell of cells){
    const {ring,c}=cell;
    cell.first=data.length/5;
    for(let i=0;i<ring.length;i++){
      const p=ring[i],q=ring[(i+1)%ring.length];
      // Neighbours traverse the same uneven seam in opposite directions.
      const mid=unit(add(p,q)),d=add(q,scale(p,-1));
      const wobble=Math.sin(dot(mid,[157,177,236]))*Math.min(.013,.10*Math.hypot(...d));
      const bend=scale(unit(cross(p,q)),wobble);
      const a1=unit(add(add(p,scale(d,.33)),bend)),b1=unit(add(add(q,scale(d,-.33)),scale(bend,-1)));
      for(const [a,b] of [[p,a1],[a1,b1],[b1,q]]){
        // Curved top, underside and two triangular sides form a closed shell.
        put(c,1);put(a,1,1);put(b,1,1);
        put(c,2);put(b,2,1);put(a,2,1);
        put(a,3);put(b,3);put(a,4);
        put(a,4);put(b,3);put(b,4)
      }
    }
    cell.length=data.length/5-cell.first
  }
  return {data:new Float32Array(data),filling}
}

function createWaxGL(gl){
  const program=gl.createProgram();
  function attach(type,source){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader)
  }
  attach(gl.VERTEX_SHADER,`
    precision highp float;
    attribute vec3 site;
    attribute vec2 band;
    uniform vec2 zoom;
    uniform mat3 basis;
    uniform vec4 chip,travel,presses[4];
    uniform float squash,thickness;
    uniform vec2 pulls[4];
    varying vec3 coord,norm;
    varying vec4 details;
    void main(){
      float layer=band.x, gap=chip.w;
      bool core=layer<.5;
      bool side=layer>2.5;
      vec3 src=core?site:normalize(mix(site,chip.xyz,.115*gap));
      vec3 n=basis*src;
      float size=core?1.-thickness:(layer==1.||layer==3.?1.:.99-thickness);
      float lip=pow(band.y,8.)*gap;
      if(layer==1.)size+=.019*lip;
      vec3 pos=n*size;
      float ao=0.;
      if(travel.w==0.){
        vec3 grad=vec3(0.);
        float depth=0.;
        vec2 pull=vec2(0.);
        for(int i=0;i<4;i++){
          vec3 delta=n-presses[i].xyz;
          float r=dot(delta,delta);
          float k=core?9.:6.;
          float force=presses[i].w*(core?.32:.087);
          float weight=exp(-k*r);
          float dent=force*weight;
          pull+=pulls[i]*exp(-3.1*r);
          depth+=dent;
          grad+=delta*(2.*k*dent);
        }
        depth=clamp(depth,-.08,.46);
        pos-=n*depth;
        pos.xy+=pull/max(1.,length(pull)*2.8);
        n.xy-=pull*.58;
        ao=max(0.,depth);
        n=normalize(n-(grad-n*dot(n,grad)));
        vec3 stretch=vec3(1.+squash,1.-.68*squash,1.-.32*squash);
        pos*=stretch;n=normalize(n/stretch);
      }else{
        pos=travel.xyz+(pos-basis*chip.xyz)*travel.w;
      }
      gl_Position=vec4(pos.xy*zoom,-pos.z*.26,1.);
      norm=n;coord=site;
      details=vec4(layer,lip,ao,gap);
    }`);
  attach(gl.FRAGMENT_SHADER,`
    precision highp float;
    varying vec3 coord,norm;
    varying vec4 details;
    uniform vec3 coat,cream,fruit;

    float hash(vec2 v){vec3 t=fract(vec3(v.xyx)*vec3(.1031,.1177,.0981));t+=dot(t,t.yzx+33.33);return fract((t.x+t.y)*t.z);}
    void main(){
      vec3 p=normalize(coord),n=normalize(norm);
      float layer=details.x,edge=details.y,depth=details.z;
      bool soft=layer<.5;
      vec3 L=normalize(vec3(-.59,.83,.72));
      float light=dot(n,L),front=clamp(n.z,0.,1.);
      float glow=pow(1.-front,2.);
      float t=p.y+.18*sin(4.*p.x+1.9*p.z)+.07*sin(5.*p.z+2.*p.y);
      float ribbons=.5+.5*sin(12.*t+3.*sin(4.*p.x+2.*p.z)+2.*sin(6.*p.z));
      float streak=pow(ribbons,6.);
      vec3 color=mix(cream,coat,smoothstep(-.85,.55,t+.055*streak));
      color=mix(color,cream,.10*streak+.07*ribbons);
      if(soft)color=mix(fruit,cream,.08+.22*ribbons+.26*streak);
      vec2 uv=(p.xy+vec2(.56,.32)*p.z)*11.;
      float seed=hash(floor(uv));
      vec2 rel=fract(uv)-(.27+.46*vec2(seed,hash(floor(uv)+4.)));
      float r=length(rel);
      if(soft){
        float bubble=1.-smoothstep(.073,.095,r);
        color+=step(.56,seed)*bubble*(.12+rel.y*2.5);
      }else{
        float fleck=1.-smoothstep(.045,.087,r);
        color=mix(color,mix(cream,vec3(1.),.5),.72*fleck*step(.48,seed));
      }
      float grain=hash(floor((p.xy+p.z*.3)*650.))-.5;
      vec3 lit=color*mix(vec3(.62,.48,.54),vec3(1.06,1.04,1.02),smoothstep(-1.,.92,light));
      lit+=vec3(.14,.087,.06)*smoothstep(.18,1.,-n.y)+glow*(.14+.13*color);
      lit-=vec3(.66,.69,.61)*depth;
      float h=max(0.,dot(n,normalize(L+vec3(0,0,1))));
      vec3 refl=reflect(vec3(0.,0.,-1.),n);
      float strip=exp(-85.*pow(abs(refl.y-.72-.12*refl.x),2.)-3.4*pow(abs(refl.x+.24),2.));
      float shiny=.21*pow(h,14.)+(soft?.64:.34)*pow(h,122.)+.24*strip;
      shiny+=.27*pow(max(0.,dot(n,normalize(vec3(.72,.44,.54)))),56.);
      lit+=shiny*(1.-min(1.,depth*3.))*(vec3(1.24)-color*.52);
      lit+=grain*(soft?.014:.036);
      if(layer>1.5)lit=layer>2.5?mix(coat*.48,cream*.97,smoothstep(3.,4.,layer))+.08*grain:cream*.78;
      else if(!soft){
        lit+=vec3(.16,.15,.12)*edge;
        lit-=.37*details.w*smoothstep(.81,1.,edge);
      }
      vec3 peak=max(lit-.88,vec3(0.));
      lit=min(lit,vec3(.88))+.12*peak/(peak+.12);
      gl_FragColor=vec4(lit,1.);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);gl.enable(gl.DEPTH_TEST);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for(const [name,num,offset] of [['site',3,0],['band',2,12]]){
    const attr=gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,num,gl.FLOAT,false,20,offset)
  }
  const loc={};
  for(const name of ['zoom','basis','chip','travel','presses[0]','pulls[0]','squash','thickness','coat','cream','fruit'])loc[name]=gl.getUniformLocation(program,name);
  let cached,filling;
  return (cells,basis,palette,zoom,press,squash,pulls)=>{
    if(cached!==cells){
      const mesh=triangles(cells);filling=mesh.filling;cached=cells;
      gl.bufferData(gl.ARRAY_BUFFER,mesh.data,gl.STATIC_DRAW)
    }
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform2fv(loc.zoom,zoom);gl.uniform4fv(loc['presses[0]'],press);
    gl.uniform1f(loc.thickness,palette.thickness);
    gl.uniform1f(loc.squash,squash);gl.uniform2fv(loc['pulls[0]'],pulls);
    for(const key of ['coat','cream','fruit'])gl.uniform3fv(loc[key],palette[key]);
    gl.uniformMatrix3fv(loc.basis,false,basis);
    gl.uniform4f(loc.travel,0,0,0,0);gl.uniform4f(loc.chip,0,0,0,0);
    gl.drawArrays(gl.TRIANGLES,0,filling);
    for(const cell of cells){
      if(cell.removed)continue;
      gl.uniform4f(loc.chip,...cell.c,cell.gap);
      gl.drawArrays(gl.TRIANGLES,cell.first,cell.length)
    }
    for(const cell of cells){
      const f=cell.flight;
      if(!f)continue;
      gl.uniformMatrix3fv(loc.basis,false,f.basis);
      gl.uniform4f(loc.travel,...f.pos,f.size);
      gl.uniform4f(loc.chip,...cell.c,1);
      gl.drawArrays(gl.TRIANGLES,cell.first,cell.length)
    }
  }
}

// Project the same shell and flight states on devices with no WebGL context.
function createWaxCanvas(canvas){
  const ctx=canvas.getContext('2d');
  const rgb=([r,g,b],v=1)=>'rgb('+[r,g,b].map(c=>Math.round(c*255*v)).join(',')+')';
  return (cells,basis,palette,zoom,press,squash,pulls)=>{
    const {width:w,height:h}=canvas,R=w*zoom[0]/2;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    ctx.setTransform(R*(1+squash),0,0,-R*(1-.68*squash),w/2,h/2);
    for(let i=0;i<8;i+=2)ctx.translate(.23*pulls[i],.23*pulls[i+1]);
    function paint(a,b){
      const g=ctx.createRadialGradient(-.34,.46,0,-.18,.15,1.27);
      g.addColorStop(0,'#fffdf6');g.addColorStop(.19,rgb(a,1.08));
      g.addColorStop(.68,rgb(b));g.addColorStop(1,rgb(a,.7));return g
    }
    const shell=paint(palette.coat,palette.cream);
    ctx.fillStyle=paint(palette.fruit,palette.fruit);ctx.beginPath();ctx.arc(0,0,1-palette.thickness,0,Math.PI*2);ctx.fill();
    const list=cells.filter(c=>c.flight||(!c.removed&&c.world[2]>-.08)).sort((a,b)=>a.world[2]-b.world[2]);
    for(const c of list){
      const f=c.flight;
      const center=f?mul(f.basis,c.c):c.world;
      ctx.beginPath();
      for(const p of c.ring){
        const pt=mul(f?f.basis:basis,p);
        const pos=f?add(f.pos,scale(add(pt,scale(center,-1)),f.size)):add(pt,scale(add(center,scale(pt,-1)),c.gap*.12));
        ctx.lineTo(pos[0],pos[1])
      }
      ctx.closePath();
      ctx.fillStyle=f?rgb(palette.coat):shell;
      ctx.lineWidth=.006;ctx.strokeStyle=c.gap>.1?'#73353295':ctx.fillStyle;
      ctx.stroke();ctx.fill()
    }
    for(let i=0;i<16;i+=4)if(press[i+3]>.01){
      const x=press[i],y=press[i+1],g=ctx.createRadialGradient(x,y,0,x,y,.36);
      g.addColorStop(0,'#63203299');g.addColorStop(.65,'#fff8');g.addColorStop(1,'#fff0');
      ctx.fillStyle=g;ctx.globalAlpha=press[i+3];ctx.fillRect(x-.36,y-.36,.72,.72);ctx.globalAlpha=1
    }
  }
}
