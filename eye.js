'use strict';
{
const RY=innerHeight>innerWidth?2.2:1.1,RYS=RY.toFixed(1),RY2=(RY*2).toFixed(1); // tall screens show more cheek, so the rain covers more of it
const COMMON=`precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DShadow;
layout(std140) uniform Frame{
  mat4 uVP,uSK,uSC,uEye;
  vec4 uCam;    // camera xyz, time
  vec4 uCamR;   // right, tan(half fov x)
  vec4 uCamU;   // up, tan(half fov y)
  vec4 uCamF;   // forward, focus distance
  vec4 uLid;    // upper height, lower height, blink, crease shift
  vec4 uGaze;   // gaze direction, lash lag
  vec4 uKey;    // key direction, intensity
  vec4 uKeyC;   // key colour, glitch
  vec4 uCur;    // cursor light position, intensity
  vec4 uCurC;   // cursor light colour, hold
  vec4 uPup;    // pupil radius, irritation, wetness, interior light
  vec4 uMisc;   // zoom, heartbeat, spin, frame
  vec4 uRes;    // width, height, blur scale, boot
};
// highlights are compressed before the MSAA resolve and expanded after it, so bright edges stay smooth
vec3 enc(vec3 c){c=clamp(c,0.,400.);return c/(1.+max(c.r,max(c.g,c.b))*.25);}
vec3 dec(vec3 c){return max(c,0.)/max(1.-max(c.r,max(c.g,c.b))*.25,.003);}
#define PI 3.14159265359
#define sat(x) clamp(x,0.,1.)
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
vec3 h13(float p){vec3 q=fract(vec3(p)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+17.3;a*=.5;}return s;}
float smx(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*h*k/6.;}
// sphere cap that carries on along its tangent instead of dropping off
float cap(vec2 p,float R,float r0){float r=length(p);if(r<r0)return sqrt(R*R-r*r);float z=sqrt(R*R-r0*r0);return z-(r-r0)*r0/z;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}

/* ---- lid anatomy. Unit = globe radius (12 mm). Anterior lid edge curves ---- */
const float HX=2.6,DU=4.4; // mesh half width, width of the unwrapped skin map
const float FB=1.; // how much face there is around the globe
const float XM=-1.47,XL=1.07,TH=.112;
float lidu(float x){return sat((x-XM)/(XL-XM));}
float bell(float u,float a,float b){float m=a/(a+b);
  return pow(max(u,1e-5),a)*pow(max(1.-u,1e-5),b)/(pow(m,a)*pow(1.-m,b));}
float cantY(float x){float u=(x-XM)/(XL-XM);return -.125+.17*smoothstep(-.25,1.25,u)-.10*smoothstep(1.,1.9,u)+(.05*(vn(vec2(x*4.3,1.))-.5)+.016*(vn(vec2(x*15.,6.))-.5))*(smoothstep(1.0,1.3,x)+smoothstep(-1.42,-1.7,x));}
float fUp(float u){return bell(u,.86,.76);}
float fLo(float u){return bell(u,1.10,.84);}
float edgeU(float x){float u=lidu(x);return cantY(x)+fUp(u)*uLid.x*(1.-uLid.z)-fLo(u)*.402*uLid.z;}
float edgeL(float x){float u=lidu(x);return cantY(x)-fLo(u)*mix(uLid.y,.375,uLid.z);}
float thick(float x){float u=lidu(x);return TH*smoothstep(0.,.13,u)*smoothstep(1.,.84,u);}
float creaseY(float x){float u=sat((x+1.62)/3.2);return cantY(x)+.02+bell(u,.52,.50)*(.68+uLid.w)+.030*(vn(vec2(x*2.3+7.,2.))-.5)+.013*(vn(vec2(x*7.1,5.))-.5)+.006*(vn(vec2(x*19.,8.))-.5);}
float creaseV(float x){return .30+1.25*vn(vec2(x*2.6+3.,11.))*(.7+.6*vn(vec2(x*8.,15.)));}
float creaseK(float x){return smoothstep(-1.62,-1.05,x)*smoothstep(1.62,1.0,x);}
/* anterior surface of the draped tissue */
float faceZ(vec2 p){
  float b=0.;
  b+=.80*smoothstep(-1.20,-2.9,p.x);
  b-=.55*smoothstep(.85,2.9,p.x);
  b+=.62*smoothstep(.66,1.75,p.y)*(1.-.35*smoothstep(.6,2.2,p.x));
  b+=.22*smoothstep(-.75,-1.8,p.y);
  b-=.05*exp(-pow((p.y+.72-.28*p.x)/.16,2.))*smoothstep(.1,-1.1,p.x)*smoothstep(-2.1,-1.3,p.x);
  b*=FB;
  // globe under the lid, relaxing into the orbit like stretched tissue
  float r=length(p),g=r<.86?sqrt(1.288-r*r):.7406-.4180*(1.-exp(-(r-.86)*2.778));
  vec3 c=uGaze.xyz*.445;vec2 q=p-c.xy;
  float cz=c.z+sqrt(max(.6162-dot(q,q),0.)+1e-5);
  g=smx(g,cz,.10);
  return g+b;
}
vec3 upperS(vec2 p){ // plate and fold share this height field; the fold rolls softly over the plate
  float z=faceZ(p),yc=creaseY(p.x),e=p.y-yc,k=creaseK(p.x)*creaseV(p.x),o=1.-.62*uLid.z;
  if(e>0.){z+=k*o*.082*(1.-exp(-e/.075))*exp(-e/.52);p.y-=k*o*.030*exp(-e/.10)*(1.-exp(-e/.03));}
  else z-=k*o*(.030*(exp(e/.05)-0.)-.010*exp(-pow((e+.13)/.08,2.)));
  z+=k*o*(.010*exp(-pow((e-.115)/.035,2.))-.012*exp(-pow((e-.165)/.022,2.)))*smoothstep(.4,.75,vn(vec2(p.x*1.7,31.)));
  return vec3(p,z);
}
vec3 lowerS(vec2 p){
  float e=cantY(p.x)-bell(sat((p.x+1.9)/3.45),1.7,1.4)*mix(uLid.y,.40,uLid.z)-p.y,z=faceZ(p),k=smoothstep(-1.6,-.9,p.x)*smoothstep(1.7,.9,p.x);
  z+=k*(.020*exp(-pow((e-.13)/.085,2.))-.020*exp(-pow((e-.34)/.06,2.))+.022*exp(-pow((e-.52)/.13,2.)));
  return vec3(p,z);
}
/* strip 0 upper margin+plate, 1 fold, 2 lower margin+cheek. b runs from the globe outward. info=(edge distance, margin param) */
const float MB=.22;
vec3 skinP(int s,float x,float b,out vec2 uv,out vec2 info){
  float u=lidu(x),yn;
  if(s==1){float yc=creaseY(x),t=b*b*.75+b*.25;yn=mix(yc,2.7,t);uv=vec2(x,yn);info=vec2(yn-edgeU(x),1.);return upperS(vec2(x,yn));}
  float ye=s==0?edgeU(x):edgeL(x),sg=s==0?1.:-1.,th=thick(x);
  vec3 A=s==0?upperS(vec2(x,ye)):lowerS(vec2(x,ye));
  float base=s==0?cantY(x)-fLo(u)*.37:cantY(x)-fLo(u)*.52;
  float RC=.0015+.0545*smoothstep(0.,.05,th);
  if(b<MB){float m=b/MB; // one rounded, slightly uneven lip from the globe out to the lash line
    vec3 d=normalize(vec3(A.x*.95,A.y*(s==0?.30:.80),.95)),I=A-d*(th+.03*smoothstep(0.,.03,th));
    vec2 q=vec2(x,ye+sg*RC);vec3 O=s==0?upperS(q):lowerS(q);float wb=(vn(vec2(x*8.+float(s)*9.,3.))-.5)*.012+(vn(vec2(x*27.,float(s)))-.5)*.004;
    vec3 K=A+(d*.10+vec3(0,-sg,0)*.10)*th;K+=d*wb*th/TH;vec3 c=mix(mix(I,K,m),mix(K,O,m),m);
    float e=mix(-th,RC,m);uv=vec2(x,base+sg*e);info=vec2(max(e,0.),m);return c;}
  float t=(b-MB)/(1.-MB);
  if(s==0){float yc=creaseY(x);yn=mix(ye+RC,max(yc,ye+RC+.002),t);uv=vec2(x,base+yn-ye);info=vec2(yn-ye,1.);return upperS(vec2(x,yn));}
  t=t*t*.7+t*.3;yn=mix(ye-RC,-2.7,t);uv=vec2(x,base-(ye-yn));info=vec2(ye-yn,1.);return lowerS(vec2(x,yn));
}
/* past the outer corner the head curves away from the lens */
vec3 turn(vec3 p){const float X0=1.08,RR=.80;if(p.x<X0)return p;float a=min((p.x-X0)/RR,1.9);return vec3(X0+RR*sin(a),p.y,p.z-RR*(1.-cos(a)));}
/* root frame for lashes: the root sits exactly on the lip */
void lashRoot(float x,float s,float row,out vec3 P,out vec3 N,out vec3 B,out vec3 T){
  float th=thick(x),RC=.004+.052*smoothstep(0.,.05,th),m=clamp((.026+row+th)/(RC+th),0.,1.);int k=s>0.?0:2;vec2 a,b;
  float bb=row<RC-.026?m*MB:MB+.02;P=skinP(k,x,bb,a,b);
  float y=s>0.?edgeU(x):edgeL(x),x2=x+.01,y2=s>0.?edgeU(x2):edgeL(x2);T=normalize(vec3(.01,(y2-y)*.6,faceZ(vec2(x2,y2))-faceZ(vec2(x,y))));
  N=normalize(vec3(P.x*.75,P.y,max(P.z,.25)));N=normalize(N-T*dot(N,T));
  B=normalize(cross(N,T));B*=s*sign(B.y+1e-4);
}
`;
const LIGHT=`uniform sampler2DShadow tSK,tSC;uniform sampler2D tSKd,tSCd;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 vogel(int i,float n,float a){float r=sqrt((float(i)+.5)/n),t=float(i)*2.39996+a;return r*vec2(cos(t),sin(t));}
/* contact-hardening shadow: blocker search, then a disc as wide as the penumbra */
float shadowK(vec3 P,vec3 N){
  vec4 h=uSK*vec4(P+N*.010,1.);vec3 q=h.xyz*.5+.5;if(any(greaterThan(abs(q-.5),vec3(.499))))return 1.;
  float a=6.283*fract(ign(gl_FragCoord.xy)+uMisc.w*.618),z=q.z-.0006,s=0.,c=0.;
  for(int i=0;i<5;i++){float d=textureLod(tSKd,q.xy+vogel(i,5.,a)*.018,0.).r;if(d<z){s+=d;c+=1.;}}
  if(c<.5)return 1.;
  float w=clamp((z-s/c)*8.*.16/5.2,.0007,.020);s=0.;
  for(int i=0;i<7;i++)s+=textureLod(tSK,vec3(q.xy+vogel(i,7.,a)*w,z),0.);
  return s/7.;}
float shadowC(vec3 P,vec3 N){
  vec4 h=uSC*vec4(P+N*.012,1.);if(h.w<.05)return 1.;vec3 q=h.xyz/h.w*.5+.5;if(any(greaterThan(abs(q-.5),vec3(.499))))return 1.;
  float a=6.283*fract(ign(gl_FragCoord.xy+7.)+uMisc.w*.618),z=q.z-.0009,s=0.;
  for(int i=0;i<4;i++)s+=textureLod(tSC,vec3(q.xy+vogel(i,4.,a)*.0042,z),0.);
  return s*.25;}
/* hairs are thinner than any penumbra: one filtered tap */
float shadowKh(vec3 P,vec3 N){vec4 h=uSK*vec4(P+N*.010,1.);vec3 q=h.xyz*.5+.5;return any(greaterThan(abs(q-.5),vec3(.499)))?1.:textureLod(tSK,vec3(q.xy,q.z-.0006),0.);}
float shadowCh(vec3 P,vec3 N){vec4 h=uSC*vec4(P+N*.012,1.);if(h.w<.05)return 1.;vec3 q=h.xyz/h.w*.5+.5;return any(greaterThan(abs(q-.5),vec3(.499)))?1.:textureLod(tSC,vec3(q.xy,q.z-.0009),0.);}
/* widen a highlight where the normal turns faster than the pixel grid can follow */
float calmR(vec3 n,float r){vec3 a=dFdx(n),b=dFdy(n);return sqrt(sqrt(min(r*r*r*r+min(.7*(dot(a,a)+dot(b,b)),.30),1.)));}
float facing(vec3 n,vec3 v){float d=max(dot(n,v),0.);return max(d,min(fwidth(d)*1.6,.6));}
float ggx(float nh,float a){a*=a;float d=nh*nh*(a*a-1.)+1.;return a*a/(PI*d*d);}
float vis(float nl,float nv,float a){float k=a*.5;return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k));}
float spec(vec3 N,vec3 V,vec3 L,float r,float f0){vec3 H=normalize(V+L);float nl=max(dot(N,L),0.),nv=max(dot(N,V),.02);
  float f=f0+(1.-f0)*pow(1.-max(dot(V,H),0.),5.);return ggx(max(dot(N,H),0.),r)*vis(nl,nv,r*r)*f*nl;}
/* eye white, shared by the globe and the conjunctiva that carries it into the corners */
vec3 scleraA(vec2 p){float r=length(p);vec3 a=mix(vec3(.650,.590,.505),vec3(.640,.625,.590),smoothstep(.95,.52,r));
  a=mix(a,vec3(.60,.47,.375),.50*smoothstep(.70,1.05,abs(p.x)));return mix(a,vec3(.52,.335,.275),.8*smoothstep(-.80,-1.03,p.x));}
float scleraO(vec3 w){float eU=edgeU(w.x*1.135)-w.y*1.135,eL=w.y*1.135-edgeL(w.x*1.135);
  return mix(mix(.22,.55,smoothstep(.80,1.02,abs(w.x))),1.,smoothstep(-.02,.30,eU))*mix(mix(.40,.7,smoothstep(.85,1.05,abs(w.x))),1.,smoothstep(-.02,.13,eL))*mix(.74,1.,smoothstep(1.10,.76,w.x))*mix(.62,1.,smoothstep(-1.12,-.80,w.x));}
/* the street: a cubemap, one sign whose tube is failing (kept apart in alpha), and passing headlights */
uniform samplerCube tCube;uniform vec3 uEm;
const vec3 SIGN=vec3(.06,.80,1.);
vec3 envL(vec3 d,float lod){vec4 c=textureLod(tCube,d,lod);return c.rgb+SIGN*c.a*uKeyC.w;}
vec3 env(vec3 d,float lod){d=normalize(d);vec4 c=textureLod(tCube,d,lod);vec3 o=c.rgb+SIGN*c.a*uKeyC.w;float w=.0075+.0011*exp2(lod);w*=w;if(lod>3.1)return o;
  for(int i=0;i<3;i++){float f=float(i),z=70.-mod(uCam.w*(7.+2.*f)+f*31.,84.),x=f<1.5?1.9:-2.1;for(int j=0;j<2;j++){vec3 v=normalize(vec3(x+(j==0?-.62:.62),-.95,z));float s=1./(1.+abs(z)*.03);vec3 a=d-v;
    o+=(f<1.5?vec3(1.,.94,.84):vec3(1.,.05,.04))*s*(9.*.0075*.0075/w)*exp(-dot(a,a)/w);}}
  return o;}
`;
// vertex shaders shared by both eyes
const VS_QUAD=`out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0.,1.);}`;
// pass: 0 camera, 1 key shadow, 2 cursor shadow
const VS_PASS=`uniform int uPass;
uniform mat4 uMV;
vec4 fish(vec4 v){float l=length(v.xyz),z=-v.z/l;return z<-.55?vec4(9.,9.,9.,1.):vec4(v.xy/l/(1.+z)/1.8,l*.6-1.,1.);} // stereographic, wider than a half sphere
vec4 proj(vec3 p){vec4 w=vec4(p,1.);return uPass==0?uVP*w:uPass==1?uSK*w:uPass==2?uSC*w:fish(uMV*w);}
`;
const VS_SKIN=VS_PASS+`uniform sampler2D tI;
layout(location=0) in vec3 g; // x in 0..1, b, strip
out vec3 P,N,Tg;out vec2 U;out vec2 I;flat out int S;
void main(){
  S=int(g.z);float x=mix(-HX,HX,g.x);vec2 u2,i2;
  P=skinP(S,x,g.y,U,I);
  float rh=textureLod(tI,.5+U/DU,2.).w*(S==1?1.:smoothstep(MB,MB+.1,g.y));vec3 T0=turn(P),TX=normalize(turn(P+vec3(.01,0,0))-T0),TZ=normalize(turn(P+vec3(0,0,.01))-T0);
  if(uPass==0){
    float e=.0035,f=S==1?.004:.0025;vec2 a,b;
    float gy=S!=1&&thick(x)<.004?max(g.y,MB+.03):g.y,b0=max(gy-f,0.),b1=min(gy+f,1.);
    vec3 X=skinP(S,x+e,gy,a,b)-skinP(S,x-e,gy,a,b),Y=skinP(S,x,b1,a,b)-skinP(S,x,b0,a,b);
    if(S==2)Y=-Y;vec3 n=cross(X,Y);float l=length(n);
    N=l>1e-11?n/l:vec3(0,0,1);if(N.z<-.6)N=-N;Tg=normalize(X);
  }else{N=vec3(0,0,1);Tg=vec3(1,0,0);}
  if(uPass==0){N=normalize(TX*N.x+vec3(0,1,0)*N.y+TZ*N.z);Tg=TX;P=T0+N*rh;}else P=T0+TZ*rh;
  gl_Position=proj(P);
}`;
const VS_FLOOR=VS_PASS+`layout(location=0) in vec3 g;out vec3 P,N;out vec2 U;
float fl(vec2 p){
  float z=faceZ(p)-mix(.175,.118,smoothstep(-1.0,-1.25,p.x)),y=p.y+.115;
  float c=exp(-pow(length(vec2((p.x+1.255)/.135,y/.098)),3.2));
  z+=.105*c+.018*c*(vn(p*34.)-.5)+.007*c*vn(p*80.);
  float pl=p.x+1.045+.9*y*y-.05*y;
  z+=.036*exp(-pow(pl/.045,2.))-.012*exp(-pow((pl+.066)/.030,2.));
  z-=.030*smoothstep(-1.02,-1.2,p.x);
  z+=.006*(vn(p*18.)-.5);float zg=cap(p,1.,.86),k=.22,h=max(k-abs(z-zg),0.)/k;
  z=mix(max(z,zg)+h*h*h*k/6.,zg,smoothstep(1.0,.84,abs(p.x+.02)));z-=.03*smoothstep(.84,.76,length(p));
  return z;}
void main(){vec2 p=vec2(mix(-1.62,1.3,g.x),mix(-.6,.55,g.y));U=p;float e=.004;
  P=vec3(p,fl(p));N=normalize(vec3(fl(p-vec2(e,0))-fl(p+vec2(e,0)),fl(p-vec2(0,e))-fl(p+vec2(0,e)),2.*e));
  gl_Position=proj(P);}`;
const VS_GLOBE=VS_PASS+`layout(location=0) in vec3 g;out vec3 P;
void main(){ // front cap of globe with corneal dome, in eye space
  float a=g.x*2.*PI,f=g.y*1.75,r;vec3 q=vec3(cos(a)*sin(f),sin(a)*sin(f),cos(f));
  float k=dot(q,vec3(0,0,.445)),d=k*k-.198025+.4225;r=max(1.,q.z>.8?k+sqrt(max(d,0.)):1.);
  P=mat3(uEye)*(q*r);gl_Position=proj(P);}`;
const VS_LASH=VS_PASS+`layout(location=0) in vec2 g; // along, side
layout(location=1) in vec4 a; // root x, side of lid, row, length
layout(location=2) in vec4 b; // start angle, end angle, sweep, clump dx
layout(location=3) in vec4 c; // radius, phase, tone, twist
out vec3 P,T;out vec3 W;out vec2 U;flat out vec3 K;
void main(){
  vec3 R,N,B,X;lashRoot(a.x,a.y,a.z,R,N,B,X);
  float t=g.x*mix(1.,g.x,.62),L=a.w,lag=uGaze.w*(a.y>0.?1.:.25)*t;
  float a0=b.x,a1=b.y+lag*1.1+.02*sin(uCam.w*1.3+c.y*6.3)*t,da=a1-a0;
  float ph=a0+da*t;
  vec3 C=R-(cos(b.x)*N+sin(b.x)*B)*.034+L*((sin(ph)-sin(a0))*N-(cos(ph)-cos(a0))*B)/da;
  vec3 D=cos(ph)*N+sin(ph)*B;
  float sw=b.z*(.30*t+1.15*t*t)+b.w*t*t*(1.6-.6*t)+c.w*sin(t*3.+c.y)*t;
  C+=X*sw*L;D=normalize(D+X*(b.z*(.30+2.3*t)+b.w*(3.2*t-1.8*t*t)));
  float r=c.x*(.72+.5*t*(1.-t))*sqrt(smoothstep(.034/L-.004/L,.034/L+.012/L,t)*.92+.08)*mix(.82,1.,smoothstep(.0,.2,t))*(uPass==0||uPass==3?1.:smoothstep(.05,.16,t))*pow(max(1.-t,0.),.62)+(uPass==0?.00016:0.);
  vec3 V=normalize(uPass==0?uCam.xyz-C:uPass==1?uKey.xyz:uPass==2?uCur.xyz-C:mat3(uEye)*vec3(0.,0.,1.1)-C);
  W=normalize(cross(D,V));P=C+W*r*g.y;T=D;U=g;K=vec3(c.z,c.y,a.y);
  gl_Position=proj(P);}`;
// downy hair that grows out of the skin itself
const VS_FUZZ=VS_PASS+`layout(location=0) in vec2 g;layout(location=1) in vec4 a; // x, b, strip, length
layout(location=2) in vec4 b; // angle, lift, phase, tone
out vec3 P,N;out vec2 U;flat out float K;
void main(){vec2 u,i;int s=int(a.z);float bb=a.y;if(s==0){float ye=edgeU(a.x),RC=.056,yc=max(creaseY(a.x),ye+RC+.002);bb=MB+(1.-MB)*(a.y-RC)/(yc-ye-RC);}
  vec3 R=skinP(s,a.x,clamp(bb,0.,1.),u,i),X=skinP(s,a.x+.006,clamp(bb,0.,1.),u,i)-R,Y=skinP(s,a.x,clamp(bb,0.,1.)+.004,u,i)-R;if(bb>1.||bb<MB)R.z-=5.;
  if(s==2)Y=-Y;vec3 n=normalize(cross(X,Y)+1e-9);if(n.z<0.)n=-n;vec3 T=normalize(X),B=cross(n,T);
  vec3 D=T*cos(b.x)+B*sin(b.x);float t=g.x;vec3 C=R+a.w*(D*t+n*(b.y*t-b.y*.75*t*t)+T*.25*sin(b.z)*t*t);
  vec3 V=normalize(uCam.xyz-C),W=normalize(cross(D,V));C=turn(C);P=C+W*g.y*.00095*sqrt(max(1.-t,0.))*smoothstep(-.02,.08,t);N=n;U=g;K=b.w;gl_Position=proj(P);}`;
// the lids and lashes as the cornea sees them
const VS_MSKIN=`uniform mat4 uMV;
vec4 fish(vec4 v){float l=length(v.xyz),z=-v.z/l;return z<-.55?vec4(9.,9.,9.,1.):vec4(v.xy/l/(1.+z)/1.8,l*.6-1.,1.);}
layout(location=0) in vec3 g;out vec3 P,N;flat out int S;void main(){S=int(g.z);float x=mix(-HX,HX,g.x);vec2 a,b;P=skinP(S,x,g.y,a,b);vec3 X=skinP(S,x+.006,g.y,a,b)-P,Y=skinP(S,x,min(g.y+.006,1.),a,b)-P;if(S==2)Y=-Y;N=normalize(cross(X,Y)+1e-9);P.z-=.55*smoothstep(-1.15,-2.,P.x)+.10*smoothstep(.55,.9,P.y);gl_Position=fish(uMV*vec4(P,1.));}`;
const FS_MSKIN=`in vec3 P,N;flat in int S;layout(location=0) out vec4 o;void main(){vec3 n=normalize(N);float k=sat(dot(n,uKey.xyz)*.8+.2);o=vec4((vec3(.52,.33,.26)*(uKeyC.rgb*uKey.w*k*.30+.05)+vec3(.02,.008,.005))*.55,1.);}`;
const FS_MLASH=`in vec3 P,T;in vec3 W;in vec2 U;flat in vec3 K;layout(location=0) out vec4 o;void main(){o=vec4(vec3(.018,.011,.008)*(1.+U.x),1.);}`;

// ---------- lens and film ----------
const FS_COC=`in vec2 v;out vec4 o;uniform sampler2D tS;
float coc(float z){return clamp((z-uCamF.w)*uRes.z,-26.,26.);}
void main(){vec2 e=.5/vec2(textureSize(tS,0));vec4 a=texture(tS,v+e*vec2(-1,-1)),b=texture(tS,v+e*vec2(1,-1)),c=texture(tS,v+e*vec2(-1,1)),d=texture(tS,v+e);  vec4 w=1./(1.+vec4(max(a.r,max(a.g,a.b)),max(b.r,max(b.g,b.b)),max(c.r,max(c.g,c.b)),max(d.r,max(d.g,d.b))));
  vec3 s=(a.rgb*w.x+b.rgb*w.y+c.rgb*w.z+d.rgb*w.w)/dot(w,vec4(1));
  float n=max(max(a.a,b.a),max(c.a,d.a));o=vec4(min(max(s,0.),vec3(400.)),coc(n)*.5);}`;
const FS_DOF=`in vec2 v;out vec4 o;uniform sampler2D tC;
void main(){vec2 px=1./vec2(textureSize(tC,0));vec4 c=textureLod(tC,v,0.);float cc=abs(c.a);vec3 s=c.rgb;float w=1.,mx=cc;
  float R=13.;for(int i=1;i<23;i++){float f=float(i),r=sqrt(f/23.)*R,a=f*2.39996323;vec4 t=textureLod(tC,v+vec2(cos(a),sin(a))*r*px,0.);
    float k=abs(t.a);if(t.a<c.a+.5)k=min(k,cc*1.6);float q=smoothstep(r-1.2,r+1.2,k);s+=t.rgb*q;w+=q;mx=max(mx,k*step(.5,q)*step(c.a,t.a));}
  o=vec4(s/w,mx);}`;
// second, smaller disc closes the gaps between the first one's taps
const FS_FILL=`in vec2 v;out vec4 o;uniform sampler2D tC;void main(){vec2 px=1./vec2(textureSize(tC,0));vec4 c=textureLod(tC,v,0.);float r=c.a*.27;vec3 s=c.rgb;float w=1.;
  if(r>.35)for(int i=0;i<8;i++){float a=float(i)*2.39996+.7,k=sqrt((float(i)+.7)/8.)*r;vec4 t=textureLod(tC,v+vec2(cos(a),sin(a))*k*px,0.);float q=smoothstep(.2,.7,t.a/max(c.a,.01));s+=t.rgb*q;w+=q;}
  o=vec4(s/w,c.a);}`;
const FS_DOWN=`in vec2 v;out vec4 o;uniform sampler2D tS;uniform float uFirst;
vec3 S(vec2 u){vec3 c=min(max(texture(tS,u).rgb,0.),vec3(240.));return uFirst>.5?c/(1.+max(c.r,max(c.g,c.b))*.04):c;}
void main(){vec2 e=1./vec2(textureSize(tS,0));
  vec3 a=S(v)*.125;a+=(S(v+e*vec2(-2,-2))+S(v+e*vec2(2,-2))+S(v+e*vec2(-2,2))+S(v+e*vec2(2,2)))*.03125;
  a+=(S(v+e*vec2(-2,0))+S(v+e*vec2(2,0))+S(v+e*vec2(0,-2))+S(v+e*vec2(0,2)))*.0625;
  a+=(S(v+e*vec2(-1,-1))+S(v+e*vec2(1,-1))+S(v+e*vec2(-1,1))+S(v+e*vec2(1,1)))*.125;o=vec4(a,1);}`;
const FS_UP=`in vec2 v;out vec4 o;uniform sampler2D tS,tB;uniform float uK;
void main(){vec2 e=1./vec2(textureSize(tS,0));vec3 a=texture(tS,v).rgb*4.;
  a+=(texture(tS,v+vec2(e.x,0)).rgb+texture(tS,v-vec2(e.x,0)).rgb+texture(tS,v+vec2(0,e.y)).rgb+texture(tS,v-vec2(0,e.y)).rgb)*2.;
  a+=texture(tS,v+e).rgb+texture(tS,v-e).rgb+texture(tS,v+vec2(e.x,-e.y)).rgb+texture(tS,v+vec2(-e.x,e.y)).rgb;
  o=vec4(mix(texture(tB,v).rgb,a/16.,uK),1);}`;
const FILM=`in vec2 v;out vec4 o;uniform sampler2D tS,tD,tB;
uniform float uSh;
vec3 scene(vec2 u){vec4 s=texture(tS,u);if(uSh>.01){vec2 e=1./vec2(textureSize(tS,0));vec3 a=texture(tS,u+vec2(e.x,0.)).rgb,b=texture(tS,u-vec2(e.x,0.)).rgb,c=texture(tS,u+vec2(0.,e.y)).rgb,d=texture(tS,u-vec2(0.,e.y)).rgb,mn=min(min(a,b),min(c,d)),mx=max(max(a,b),max(c,d));s.rgb=clamp(s.rgb+(s.rgb-(a+b+c+d)*.25)*uSh,min(mn,s.rgb),max(mx,s.rgb));}vec4 d=texture(tD,u);float c=max(abs(clamp((s.a-uCamF.w)*uRes.z,-26.,26.))*.5,d.a);
  return mix(max(s.rgb,0.),d.rgb,smoothstep(.45,1.5,c));}
vec3 plain(vec2 u){vec4 s=texture(tS,u);vec4 d=texture(tD,u);float c=max(abs(clamp((s.a-uCamF.w)*uRes.z,-26.,26.))*.5,d.a);return mix(max(s.rgb,0.),d.rgb,smoothstep(.45,1.5,c));}
vec3 tone(vec3 x){ // filmic curve with a soft highlight desaturation
  float p=max(x.r,max(x.g,x.b));x=mix(x,vec3(dot(x,vec3(.25,.6,.15))),.55*smoothstep(1.5,14.,p));
  x*=.92;vec3 a=x*(2.51*x+.03),b=x*(2.43*x+.59)+.14;return sat(a/b);}
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
float tri(vec2 p){float a=h21(p+fract(uMisc.w*.137)*91.),b=h21(p+47.+fract(uMisc.w*.137)*91.);return a+b-1.;}
`;
// light that entered the skin leaves it blurred, red furthest: six gaussians measured on real skin
const FS_SSSD=`in vec2 v;out vec4 o;uniform sampler2D tS;uniform float uL;vec4 S(vec2 u){return textureLod(tS,u,uL);}
void main(){vec2 e=1./vec2(textureSize(tS,int(uL)));vec4 a=S(v)*.125;a+=(S(v+e*vec2(-2,-2))+S(v+e*vec2(2,-2))+S(v+e*vec2(-2,2))+S(v+e*vec2(2,2)))*.03125;
  a+=(S(v+e*vec2(-2,0))+S(v+e*vec2(2,0))+S(v+e*vec2(0,-2))+S(v+e*vec2(0,2)))*.0625;a+=(S(v+e*vec2(-1,-1))+S(v+e*vec2(1,-1))+S(v+e*vec2(-1,1))+S(v+e*vec2(1,1)))*.125;o=max(a,0.);}`;
const FS_SSS=`in vec2 v;out vec4 o;uniform sampler2D tS,tD0,tDc;
vec4 bic(float l){vec2 s=vec2(textureSize(tDc,int(l))),p=v*s-.5,f=fract(p);p-=f;vec2 a=(1.-f)*(1.-f)*(1.-f)/6.,d=f*f*f/6.,b=(4.-6.*f*f+3.*f*f*f)/6.,c=1.-a-b-d,g0=a+b,g1=c+d;vec2 h0=(p-.5+b/g0)/s,h1=(p+1.5+d/g1)/s;
  return (textureLod(tDc,vec2(h0.x,h0.y),l)*g0.x+textureLod(tDc,vec2(h1.x,h0.y),l)*g1.x)*g0.y+(textureLod(tDc,vec2(h0.x,h1.y),l)*g0.x+textureLod(tDc,vec2(h1.x,h1.y),l)*g1.x)*g1.y;}
float lv(float px){return clamp(log2(max(px*1.15,1.))-1.,0.,7.);}
vec3 G(float px){float l=lv(px),f=floor(l);vec4 a=mix(bic(f),bic(min(f+1.,7.)),l-f);return a.rgb/max(a.a,.02);}
vec3 L(float px){float l=lv(px);vec2 e=.35*exp2(l)/vec2(textureSize(tDc,0));vec4 a=textureLod(tDc,v+e,l)+textureLod(tDc,v-e,l)+textureLod(tDc,v+vec2(e.x,-e.y),l)+textureLod(tDc,v+vec2(-e.x,e.y),l);return a.rgb/max(a.a,.02);}
void main(){vec4 s=texture(tS,v),d=texture(tD0,v);vec3 c=dec(s.rgb);
  if(d.a>.003){float u=uRes.y/(2.*uCamU.w*7.15)/12.; // pixels per millimetre
    vec3 n=d.rgb/d.a;vec3 k=n*vec3(.10,.24,.36);
    k+=L(.080*u)*vec3(.143,.215,.289)+L(.22*u)*vec3(.150,.316,.324)+L(.433*u)*vec3(.207,.198,.024)+L(.753*u)*vec3(.180,.027,.003)+G(1.5*u)*vec3(.220,.004,0.);c+=k*d.a;}
  o=vec4(min(c,vec3(400.)),s.a);}`;

const FS_GLOW=`in vec2 v;out vec4 o;uniform sampler2D tS;void main(){vec3 c=textureLod(tS,v,0.).rgb;float m=max(c.r,max(c.g,c.b));o=vec4(min(c*smoothstep(1.4,3.2,m),vec3(14.)),1.);}`;
const FS_HALO=`in vec2 v;out vec4 o;uniform sampler2D tG;void main(){
  vec3 g=vec3(0);for(int i=2;i<6;i++){float l=float(i),s=exp2(l)*2./uRes.x;g+=(textureLod(tG,v,l).rgb*2.+textureLod(tG,v+vec2(s*1.6,0.),l).rgb+textureLod(tG,v-vec2(s*1.6,0.),l).rgb)*.25;}
  vec3 st=vec3(0);for(int i=1;i<=10;i++){float f=float(i),d=f*f*.0018+f*.0045;st+=(textureLod(tG,v+vec2(d,0.),3.).rgb+textureLod(tG,v-vec2(d,0.),3.).rgb)*exp(-f*.33);}
  o=vec4(g*.045+st*vec3(.35,.75,1.)*.010,1.);}`;
const FS_FILM=FILM+`uniform sampler2D tH;
void main(){vec2 q=v-.5;float asp=uRes.x/uRes.y;float r2=dot(q*vec2(asp,1.),q*vec2(asp,1.));
  vec2 ca=q*r2*.0009;vec3 c=scene(v);if(r2>.10){vec3 p0=plain(v);c.r=max(c.r+plain(v+ca).r-p0.r,0.);c.b=max(c.b+plain(v-ca).b-p0.b,0.);}
  // halation only round real light sources, stretched sideways by the anamorphic glass
  c+=textureLod(tH,v,0.).rgb;
  c*=1.-.34*smoothstep(.15,1.45,r2);c*=1.05*uRes.w;c=tone(c);float l=dot(c,vec3(.3,.6,.1));c=mix(c,c*c*(3.-2.*c),.18);c+=vec3(.0015,.0025,.0045)*(1.-l);
  c=srgb(c);vec2 p=gl_FragCoord.xy;c+=vec3(tri(p),tri(p+31.),tri(p+57.))*.0055*(1.25-l)+tri(p*.5+9.)*.0045;o=vec4(c+tri(p+13.)/255.,1.);}`;
// fittings that are real geometry: port shell, pins, plug, cable
const VS_PART=VS_PASS+`layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 a;out vec3 P,N;out vec2 U;flat out float id;void main(){P=p;N=n;U=a.xy;id=a.z;gl_Position=proj(p);}`;
const FS_PART=`in vec3 P,N;in vec2 U;flat in float id;layout(location=0) out vec4 o;layout(location=1) out vec4 dO;void main(){vec3 n=normalize(N),V=normalize(uCam.xyz-P);if(!gl_FrontFacing)n=-n;int k=int(id+.5);
  vec3 F0=vec3(.045),al=vec3(.014);float ro=.5,s=fbm(P.xy*13.+P.z*7.);if(k==0){F0=vec3(.58,.59,.61)*(.5+.7*s);ro=.12+.26*s;al=vec3(.01);}else if(k==2){F0=vec3(.72,.55,.26)*(.6+.5*s);ro=.25;}else if(k==3){float w=sin(U.x*420.+U.y*12.5664);al=vec3(.018,.018,.020)*(.6+.5*w);ro=.62;n=normalize(n+vec3(0.,0.,1.)*w*.10);}else if(k==4){al=vec3(.62,.50,.012);ro=.45;}
  ro=calmR(n,ro);float sh=shadowK(P,n),sc=shadowC(P,n);vec3 K=uKeyC.rgb*uKey.w*sh,cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 C=uCurC.rgb*uCur.w/(d2+.12)*sc;
  vec3 c=al*(K*sat(dot(n,uKey.xyz))+C*sat(dot(n,cl))+envL(n,8.)*2.)/PI*1.6+F0*(K*spec(n,V,uKey.xyz,max(ro,.25),1.)+C*spec(n,V,cl,max(ro,.25),1.))*.6+env(reflect(-V,n),mix(.6,7.,sqrt(ro)))*(F0+(1.-F0)*pow(1.-facing(n,V),5.)*(1.-ro)*.6)*1.35;
  o=vec4(enc(c),P.z);dO=vec4(0);}`;

// ---------- iris and vessel bakes ----------
const IRIS_COMMON=`uniform vec4 uCr[30];uniform float uSeed;
float push(float th,float r){
  for(int i=0;i<30;i++){vec4 c=uCr[i];float d=th-c.x;d-=6.2831853*floor(d/6.2831853+.5);
    float e=exp(-pow(abs((r-c.y)/c.w),2.4));float w=c.z*e;
    th+=(d<0.?-1.:1.)*w*exp(-pow(d/(1.9*c.z+1e-4),2.));}
  return th;}
`;
const VS_IRIS=IRIS_COMMON+`uniform vec4 uA,uB;uniform vec2 uC; // A: count,r0,r1,width  B: h0,h1,wander,colour bias  C: jitter r, kind
out float s;out vec4 D;out float R;out float H;
void main(){
  int id=gl_InstanceID;float f=float(id);vec3 q=h13(f+uSeed*17.+uA.y*900.),q2=h13(f*1.7+uSeed*5.+311.);
  float n=43.,t=float(gl_VertexID/2)/n;float side=float(gl_VertexID&1)*2.-1.;
  float r0=uA.y+(q.x-.5)*uC.x,r1=uA.z+(q.y-.5)*uC.x;
  vec2 p[3];
  for(int k=0;k<3;k++){float tt=t+(float(k)-1.)*.01;float r=mix(r0,r1,tt);
    float th=6.2831853*(f+q.z)/uA.x;
    if(uC.y>.5)th+=(tt-.5)*(.16+.2*q2.y);
    if(uC.y>.5)r=uA.y+(q.x-.5)*uC.x+.022*sin(th*21.+uSeed)+.016*sin(th*47.+2.)+.03*(vn(vec2(th*3.,uSeed))-.5);
    th+=uB.z*(sin(r*(6.+6.*q2.x)+q2.y*6.3)*.55+sin(r*(17.+11.*q2.z)+q.x*6.3)*.18+(vn(vec2(th*7.,r*3.+uSeed))-.5)*2.0+(q2.z-.5)*4.*(r-.3)*step(uB.y,.6)+(q2.z-.5)*1.2*r);
    th=push(th,r);
    float R=mix(.2,1.,r);p[k]=R*vec2(cos(th),sin(th));if(k==1)D.w=r;}
  vec2 tg=normalize(p[2]-p[0]+1e-6);
  float w=uA.w*(.55+.9*q2.x)*(.35+.65*sin(PI*sat(t*.97+.015)))*(1.+.35*sin(t*17.+q.x*9.));
  s=side;H=mix(uB.x,uB.y,q2.z)*(.82+.18*sin(t*6.+q.y*6.3));R=D.w;D.xyz=vec3(q.y,q2.y,uB.w);
  gl_Position=vec4(p[1]+vec2(-tg.y,tg.x)*w*side,-H,1.);}`;
const FS_IRIS=`in float s;in vec4 D;in float R,H;layout(location=0) out vec4 c;uniform vec3 uFib,uDeep,uCol,uPig;uniform vec4 uMix;uniform float uSeed;uniform vec2 uKind; // height pass?, opacity
float gold(vec2 p,float r){float a=atan(p.y,p.x);vec2 q=vec2(cos(a),sin(a));float n=fbm(q*2.6+r*1.7+uSeed)-.5,m=fbm(q*8.+r*5.+uSeed*2.)-.5;return smoothstep(uMix.x+uMix.y,uMix.x-uMix.y*.6,r+n*.62+m*.26);}
void main(){float g=exp(-s*s*2.6);
  if(uKind.x>.5){c=vec4(H*(.45+.55*g)*smoothstep(1.,.6,abs(s)),0.,0.,1.);return;}
  vec2 p=gl_FragCoord.xy/uMix.z*2.-1.;float col=sat(gold(p,R)+.30*(D.x-.5));
  vec3 f=mix(uFib*vec3(1.04,1.,.93),uFib*vec3(.90,.96,1.02),D.x);f=mix(f,uCol*(.80+.4*D.y),col*(.72+.28*D.x));
  f=mix(uDeep,f,sat((H-.10)*1.35+D.z));f*=.78+.40*D.y;
  float al=uKind.y*g*(.55+.45*D.y);c=vec4(sqrt(sat(f*uMix.w))*al,al);}`;
const FS_IRISBG=`in vec2 v;layout(location=0) out vec4 c;uniform vec3 uFib,uDeep,uCol;uniform vec4 uMix;uniform float uSeed;uniform vec2 uKind;
void main(){vec2 p=v*2.-1.;float r=(length(p)-.2)/.8,a=atan(p.y,p.x);vec2 q=vec2(cos(a),sin(a));float n=fbm(q*5.+r*3.+uSeed)*.6+.4*fbm(vec2(a*16.,r*3.));
  if(uKind.x>.5){c=vec4(.05+.12*n,0.,0.,1.);return;}
  vec3 d=mix(uDeep*.45,uDeep*1.1,n);d=mix(d,uCol*.30,smoothstep(uMix.x+.2,uMix.x-.1,r+(fbm(q*2.6+uSeed)-.5)*.6)*.75);c=vec4(sqrt(sat(d*uMix.w)),1.);}`;
const FS_IRISN=IRIS_COMMON+`
#ifdef GOTHIC
#define PIT .10
#else
#define PIT .42
#endif
in vec2 v;layout(location=0) out vec4 o;layout(location=1) out vec4 c2;uniform sampler2D tH,tC;uniform vec3 uPig;uniform vec4 uMix;uniform vec4 uSpot[8];
float H(vec2 u){vec2 p=u*2.-1.;float r=(length(p)-.2)/.8,a=atan(p.y,p.x);float h=textureLod(tH,u,0.).r;
  // contraction furrows
  float f=0.;for(int i=0;i<5;i++){float fi=float(i);float rr=.47+.098*fi+.030*sin(a*(1.+mod(fi,3.))+fi*2.+uSeed)+.018*sin(a*5.+fi*4.);
    f+=exp(-pow((r-rr)/.024,2.))*smoothstep(.50,.82,vn(vec2(cos(a),sin(a))*2.2+fi*7.+uSeed));}
  h-=.15*f;
  // pupillary ruff
  float b=abs(fract(a*70./6.2831853+.3*vn(vec2(a*20.,1.)))-.5)*2.;h+=.45*exp(-pow((r-.004)/.017,2.))*(1.-.55*b*b);
  return h*smoothstep(1.06,.93,r)+.0;}
void main(){vec2 e=vec2(1./float(textureSize(tH,0).x),0.);float h=H(v);
  vec2 g=vec2(H(v+e)-H(v-e),H(v+e.yx)-H(v-e.yx));
  vec2 e2=e*3.;vec2 g2=vec2(textureLod(tH,v+e2,1.).r-textureLod(tH,v-e2,1.).r,textureLod(tH,v+e2.yx,1.).r-textureLod(tH,v-e2.yx,1.).r);
  float ao=1.-sat((textureLod(tH,v,4.).r-h)*1.5)*.6-sat((textureLod(tH,v,6.).r-h)*1.2)*.4;
  o=vec4(g*.40+g2*.60,sat(ao),h);
  vec3 c=textureLod(tC,v,0.).rgb;c*=c;vec2 p=v*2.-1.;float r=(length(p)-.2)/.8,a=atan(p.y,p.x);
  float ru=smoothstep(.034,.0,r);c=mix(c,vec3(.030,.014,.007),ru*.95);
  for(int i=0;i<8;i++){vec4 s=uSpot[i];float d=length((p-s.xy)*(1.+.5*vn(p*30.)))/max(s.z,1e-4);c=mix(c,uPig*(.6+.8*vn(p*60.)),s.w*smoothstep(1.,.45,d));}
  vec2 q=vec2(cos(a),sin(a));c*=(.72+.56*fbm(q*3.4+r*2.6+uSeed))*mix(PIT,1.,smoothstep(.12,.50,h));
  c=mix(c,vec3(dot(c,vec3(.3,.5,.2)))*vec3(1.06,1.03,.94),.22*smoothstep(.35,.7,fbm(q*2.+r*4.+uSeed+9.))); // milky stroma
  c2=vec4(sqrt(sat(c)),1.);}`;
const VS_VEIN=`layout(location=0) in vec4 p;layout(location=1) in vec2 q;out float s;out float w;out float e;uniform float uS;
void main(){s=p.z;w=p.w;e=q.x;gl_Position=vec4(p.xy*uS,0.,1.);}`;
const FS_VEIN=`in float s,w,e;out vec4 o;uniform vec4 uM;void main(){float k=pow(max(1.-s*s,0.),1.3);o=uM*k*w;}`;

// ---------- skin, built up in layers of real height (unit = 12 mm) ----------
// tension field: lines run round the eye like ripples and splay over the cheek
const FIELD=`// offset from the closed slit between the lids: no centre point, so no whorl
vec2 slit(vec2 p){float x=p.x+.2,o=sqrt(max(abs(x)-.95,0.)*max(abs(x)-.95,0.)+.0004)-.02;float u=lidu(p.x);return vec2(sign(x)*o+.10*x,(p.y-(cantY(p.x)-fLo(u)*.44))*1.25);}
float tens(vec2 p){vec2 q=slit(p);float a=atan(q.x,abs(q.y)+.02)*(q.y>0.?-1.:1.);return a+.38*(fbm(p*1.3+3.)-.5)*2.+.22*(fbm(p*4.1)-.5);}
float lidNear(vec2 p){float u=lidu(p.x),yu=cantY(p.x)-fLo(u)*.37,yl=cantY(p.x)-fLo(u)*.52;return p.y>yu?smoothstep(1.05,.55,p.y-yu):smoothstep(.62,.12,yl-p.y);}
`;
// furrows: thousands of short crossing strokes that follow the field
const VS_FUR=FIELD+`uniform vec4 uF,uW; // count, turn from field, jitter, seed | half width, depth, length, lid only/not
out float s;out float t;out float D;
void main(){float id=float(gl_InstanceID);vec3 h=h13(id*1.37+uF.w*71.),g=h13(id*2.11+uF.w*37.+500.);vec2 p=(h.xy-.5)*DU;float L=lidNear(p);
  float keep=uW.w>.5?L:uW.w<-.5?1.-L:1.;keep*=.45+1.1*vn(p*2.6+uF.w*5.);
  t=float(gl_VertexID/2)/20.;s=float(gl_VertexID&1)*2.-1.;float len=uW.z*(.35+1.3*g.x*g.x)*mix(1.,.72,L);int n=gl_VertexID/2;bool cr=uW.w>1.5;if(cr){p.x=mix(-1.35,1.25,h.x);p.y=creaseY(p.x)+(h.y-.5)*(h.y-.5)*sign(h.y-.5)*.46+.012*sign(h.y-.5);keep=1.1;}float ds=len/20.,off=uF.y+(g.y-.5)*uF.z,a=0.;
  for(int i=0;i<n;i++){a=(cr?atan(creaseY(p.x+.02)-creaseY(p.x-.02),.04):tens(p))+off+1.1*(vn(p*17.+h.z*9.)-.5);p+=vec2(cos(a),sin(a))*ds;}a=(cr?atan(creaseY(p.x+.02)-creaseY(p.x-.02),.04):tens(p))+off+1.1*(vn(p*17.+h.z*9.)-.5);
  float w=uW.x*(.55+.9*g.z)*(.6+.8*vn(vec2(t*6.+h.z*30.,id)));D=uW.y*(.35+1.1*h.z)*smoothstep(0.,.40,t)*smoothstep(1.,.58,t)*mix(1.,cr?1.:.62,L);
  if(h.z*.0+h11(id+uF.w)>keep)D=0.;
  gl_Position=D<=0.?vec4(2.,2.,2.,1.):vec4((p+vec2(-sin(a),cos(a))*w*s)/(DU*.5),0.,1.);}`;
const FS_FUR=`in float s,t,D;out vec4 o;void main(){float k=max(1.-abs(s),0.);o=vec4(D*(k*k*(3.-2.*k)*.6+k*.4)*100.,0.,0.,1.);}`;
// pits, follicles and small blemishes stamped one by one
const VS_PIT=`layout(location=0) in vec4 a;layout(location=1) in vec4 b;out vec2 q;flat out vec4 K;void main(){vec2 c=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)*2.-1.;q=c*2.2;K=b;gl_Position=vec4((a.xy+c*2.2*a.z)/(DU*.5),0.,1.);}`;
const FS_PIT=`in vec2 q;flat in vec4 K;layout(location=0) out vec4 o; // K: depth, rim, kind, seed
void main(){vec2 p=q*mat2(1.,.25*sin(K.w*9.),0.,1.+.35*sin(K.w*5.));float a=atan(p.y,p.x),r=length(p)*(1.+.16*sin(a*2.+K.w*7.)+.10*sin(a*3.+K.w*3.)+.12*(vn(p*3.+K.w*9.)-.5));
  float pit=exp(-pow(r/.78,3.2)),rim=exp(-pow((r-1.18)/.38,2.)),dome=exp(-r*r*.55);
  o=K.z<.5?vec4((-K.x*pit+K.y*rim)*100.,pit*.9,0.,0.):vec4((K.y*1.7*dome*(1.-.8*smoothstep(.62,.20,r))-K.x*exp(-pow(r/.40,2.)))*100.,exp(-pow(r/.36,2.)),dome*.55,exp(-pow(r/.46,2.)));}`;
const FS_SKINH=FIELD+`in vec2 v;out vec4 o;uniform sampler2D tF,tC,tP; // furrows, creases, pits
// closed plateaus of very unequal size, sheared along the tension lines
vec2 net(vec2 p){vec2 i=floor(p),f=p-i;float A=9.,B=9.;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 g=vec2(x,y),h=h22(i+g+17.);vec2 d=g+h-f;float l=length(d)-.62*h21(i+g+41.);if(l<A){B=A;A=l;}else if(l<B)B=l;}return vec2(A,B-A);}
float plates(vec2 p,float s,float w){vec2 q=slit(p);float r=length(q),sd=smoothstep(.05,.5,abs(q.x));vec2 z=vec2(mix(p.x,p.y*sign(q.x),sd),r)*s;z+=.55*vec2(fbm(p*s*.42)-.5,fbm(p*s*.42+9.)-.5)*2.;z=rot(.35*sin(r*3.))*z*vec2(.78,1.12);float e=net(z).y;return smoothstep(w,0.,e)*(.35+.9*vn(p*s*.33+4.));}
void main(){vec2 p=(v-.5)*DU;float L=lidNear(p),f=textureLod(tF,v,0.).r,c=textureLod(tC,v,0.).r,m=0.;
  float pa=plates(p,mix(27.,38.,L),.17),pb=plates(p+3.1,mix(62.,80.,L),.22);f=max(f*.80,max(pa*mix(.30,.17,L),pb*mix(.13,.085,L)));
  // plateaus between furrows are gently domed, uneven and carry their own crumple
  float fb=textureLod(tF,v,3.5).r,h=-f+.45*(fb-f)*0.-c;
  h+=.26*mix(1.,.6,L)*(fbm(p*vec2(38.,52.))-.5)+.10*(vn(p*150.)-.5)+.55*(fbm(p*8.)-.5);
  h+=textureLod(tP,v,0.).r;o=vec4(h,0,0,1);}`;
const FS_SKINN=FIELD+`in vec2 v;layout(location=0) out vec4 o;layout(location=1) out vec4 c;uniform sampler2D tH,tV,tP;
void main(){float n=float(textureSize(tH,0).x);vec2 e=vec2(1./n,0.);float h=textureLod(tH,v,0.).r,k=.01*n/(2.*DU);
  vec2 g=vec2(textureLod(tH,v+e,0.).r-textureLod(tH,v-e,0.).r,textureLod(tH,v+e.yx,0.).r-textureLod(tH,v-e.yx,0.).r)*k;
  float cav=sat(.62+(h-textureLod(tH,v,4.5).r)*1.05+(h-textureLod(tH,v,6.).r)*.35);o=vec4(g,cav,h);
  vec2 p=(v-.5)*DU;float x=p.x,u=lidu(x),yu=cantY(x)-fLo(u)*.37,yl=cantY(x)-fLo(u)*.52,up=step(yu,p.y),d=up>.5?p.y-yu:yl-p.y,L=lidNear(p);vec4 pt=textureLod(tP,v,0.);
  // melanin: broad drifts, a few soft lentigines. blood: blotches, margins, inner corner, hollow
  float mel=.235+.10*(fbm(p*1.7+5.)-.5)+.075*(fbm(p*6.+1.)-.5)+.05*(fbm(p*24.)-.5)+.030*L;
  for(int i=0;i<4;i++){float s=2.6+float(i)*2.3;vec2 q=p*s+float(i)*13.7+.25*vec2(vn(p*9.),vn(p*9.+5.)),ic=floor(q),r=h22(ic);float on=step(.72,h21(ic+5.)),z=.05+.13*h21(ic+8.);mel+=on*(.05+.16*h21(ic+2.))*smoothstep(z,z*.25,length(q-ic-.2-.6*r)+.05*(vn(p*60.)-.5));}
  float bl=.185+.24*(fbm(p*2.4+9.)-.45)+.15*(fbm(p*9.+2.)-.5)+.10*(fbm(p*34.)-.5)+.10*L;
  bl+=.26*exp(-d/.050)*smoothstep(1.42,1.05,abs(x+.2))+.34*exp(-pow(length((p-vec2(-1.50,-.13))*vec2(1.,1.3))/.30,2.));
  bl+=.10*(1.-up)*smoothstep(.10,.34,d)*smoothstep(.95,.40,d)*smoothstep(.9,-.7,x);
  for(int i=0;i<2;i++){vec2 q=p*(1.9+float(i)*1.7)+21.+float(i)*7.,ic=floor(q);float on=step(.80,h21(ic));bl+=on*.22*exp(-pow(length(q-ic-.25-.5*h22(ic))/.085,2.));}
  bl+=pt.b*.50;mel+=pt.g*.10+pt.a*.80;
  vec4 V=textureLod(tV,v,0.);bl+=V.r*.30*(.25+.55*L);float vein=V.g*.55*(.35+.65*L)+.10*(1.-up)*smoothstep(.10,.34,d)*smoothstep(.95,.40,d)*smoothstep(.9,-.7,x);
  float oil=sat(.30+.95*(fbm(p*3.3+17.)-.42)+.25*(1.-L)*smoothstep(-.9,-1.8,x)+pt.g*.35);
  c=vec4(sat(mel),sat(bl*.8),sat(vein),oil);}`;
// corneocytes: overlapping, uneven plates; periodic so it can tile
const FS_CELL=`in vec2 v;out vec4 o;uniform float uTile;const float N=116.;
#define TILE uTile
vec2 w(vec2 i){return mod(i,N);}
vec4 cell(vec2 p){vec2 i=floor(p),f=p-i;float A=9.,B=9.;vec2 ia=vec2(0),da=vec2(0),ib=vec2(0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),j=h22(w(i+g)+3.),d=g+.10+.80*j-f;float l=length(d*mat2(1.,.18,-.12,1.))-.26*h21(w(i+g)+9.);if(l<A){B=A;ib=ia;A=l;ia=w(i+g);da=d;}else if(l<B){B=l;ib=w(i+g);}}
  float up=h21(ia+31.),un=h21(ib+31.),fl=step(.93,h21(ia+77.));vec2 td=normalize(h22(ia+13.)-.5+1e-4);float e=B-A;
  float h=.55*up+dot(da,td)*(.38+.9*fl)*(-1.);h-=.16*smoothstep(.10,.0,e)*step(up,un);h+=.35*fl;return vec4(h,e,fl,up);}
float H(vec2 u){vec2 p=u*N;float m=6.2831853/N;p+=.35*vec2(sin(p.y*m*9.)+.6*sin(p.y*m*23.+1.),sin(p.x*m*11.+2.)+.6*sin(p.x*m*19.));return cell(p).x+.05*vn(w(p*6.));}
void main(){vec2 e=vec2(1./TILE,0.);float h=H(v);vec2 p=v*N;float m=6.2831853/N;p+=.35*vec2(sin(p.y*m*9.)+.6*sin(p.y*m*23.+1.),sin(p.x*m*11.+2.)+.6*sin(p.x*m*19.));vec4 c=cell(p);
  o=vec4((H(v+e)-H(v-e))*TILE/(2.*N),(H(v+e.yx)-H(v-e.yx))*TILE/(2.*N),c.z,smoothstep(0.,.10,c.y));}`;
const FS_SKIN=`in vec3 P,N,Tg;in vec2 U;in vec2 I;flat in int S;layout(location=0) out vec4 o;layout(location=1) out vec4 dO;uniform sampler2D tN,tA,tD,tI,tIm,tR,tW;
void main(){
  vec2 ur=vec2(U.x/4.4+.5,U.y/${RY2}+.5);vec4 rn=texture(tR,ur);float dr=smoothstep(.05,.5,rn.w)*step(abs(ur.y-.5),.5),film=texture(tW,ur).r*step(abs(ur.y-.5),.5);
  vec2 u=.5+(U-rn.xy*.010*dr)/DU;u=1.-abs(1.-abs(u));vec4 n=texture(tN,u),m=texture(tA,u),im=texture(tI,u),ik=texture(tIm,u);float met=im.z,scar=ik.b*(1.-met);
  vec3 Ng=normalize(N),T=normalize(Tg-Ng*dot(Ng,Tg)),B=cross(Ng,T),V=normalize(uCam.xyz-P);
  float has=S==1?0.:smoothstep(.01,.08,thick(P.x))*(1.-.8*smoothstep(.85,1.,uLid.z)),mar=has*smoothstep(.86,.58,I.y),wet=has*smoothstep(.70,.50,I.y);
  // skin cells come in as they become resolvable
  vec2 du=U/.35;float ppc=.0030/max(length(fwidth(U)),1e-6),cs=smoothstep(1.2,5.,ppc);vec4 ce=texture(tD,du),c2=texture(tD,du.yx*.73+.31);
  vec2 cg=(ce.xy*.80+c2.xy*.40)*cs*.24;
  vec2 sl=n.xy*mix(1.,.10,mar)+cg*(1.-mar);
  if(mar>.01){vec2 q=U*vec2(60.,75.);sl+=mar*.16*vec2(vn(q)-vn(q+vec2(.5,0)),vn(q)-vn(q+vec2(0,.5)));q=U*vec2(230.,260.);sl+=mar*.13*vec2(vn(q)-vn(q+vec2(.5,0)),vn(q)-vn(q+vec2(0,.5)));q=U*vec2(7.,5.);sl+=mar*.42*vec2(vn(q)-vn(q+vec2(.5,0)),1.5*(vn(q+9.)-vn(q+vec2(0,.5)+9.)));q=U*vec2(120.,16.);sl+=mar*.10*vec2(vn(q)-vn(q+vec2(.5,0)),0.);q=U*vec2(34.,210.);sl+=mar*.12*vec2(0.,vn(q)-vn(q+vec2(0,.5)));}
  sl=mix(sl,sl*.35,scar)*(1.-met)+im.xy;if(met>.01){vec2 q=U*320.;sl+=met*mix(.10,.012,ik.r)*vec2(vn(q)-vn(q+vec2(.5,0)),vn(q)-vn(q+vec2(0,.5)));}
  vec3 Nd=normalize(Ng-(T*sl.x+B*sl.y));vec3 Nw=normalize(Ng-(T*rn.x+B*rn.y));
  float e=I.x,hot=uPup.y;
  // chromophores
  float mel=m.r,bl=m.g*1.25+hot*.5*exp(-e/.12)*smoothstep(1.42,1.05,abs(U.x+.2)),ve=m.b;
  mel=mix(mel,mel*.45,scar);bl+=scar*(.62+.55*fbm(U*30.));
  mel=mix(mel,(S==0?.05:.10)+.10*(vn(U*vec2(9.,30.))-.5),mar);bl=mix(bl,(S==0?.24:.43)+.62*(fbm(U*vec2(13.,30.))-.5),mar);ve=mix(ve,.02,mar);
  mel+=.13*(1.-mar);vec3 a=vec3(.80,.74,.70)*mix(1.,.78,mar)*exp(-mel*vec3(.62,1.35,2.35)-bl*vec3(.13,1.05,.88)-ve*vec3(.62,.40,.14));
  a*=mix(1.,.93+.05*ce.w+.05*c2.z,cs);a=mix(a,a*vec3(1.08,1.10,1.10),cs*.5*ce.z);
  if(S!=1){float gx=U.x*17.+.7*vn(vec2(U.x*6.,1.)),gl=length(vec2((fract(gx)-.5)/17.*(1.+.6*h11(floor(gx))),(I.y-.44)*.13));a*=1.+mar*(.10*smoothstep(.0075,.003,gl)-.20*smoothstep(.0035,.001,gl));}
  // occlusion
  float yc=creaseY(P.x),k=creaseK(P.x)*(1.-.6*uLid.z)*creaseV(P.x),dc=P.y-yc,ao=1.,fold=S==1?exp(-dc/.030):S==0?exp(min(dc,0.)/.055):0.;
  ao*=1.-min(k*.21*fold,.5);if(S==0)ao*=mix(1.,.62,mar*smoothstep(.9,.2,I.y));ao*=1.-.22*exp(-pow(length((P.xy-vec2(-1.46,-.12))*vec2(1.,1.6))/.10,2.));
  ao*=1.-.42*scar*scar;float cav=mix(n.z,.62,mar),cao=mix(1.,smoothstep(-.15,.75,cav),.75);
  vec3 L=uKey.xyz,K=uKeyC.rgb*uKey.w;float sh=shadowK(P,Ng);sh=mix(sh,1.,.12*k*fold);{float ns=smoothstep(-1.95,-.98,P.x+.24*P.y+.05*sin(P.y*3.+1.));sh=mix(min(sh,mix(ns,1.,.35)),ns*ns,smoothstep(-.62,-1.0,P.x));} // the bridge of the nose takes the magenta away gradually
  float pool=exp(-dot(P.xy-vec2(-.35,.12),P.xy-vec2(-.35,.12))*.15);K*=pool;
  vec3 cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);float at=uCur.w/(d2+.12),sc=shadowC(P,Ng);vec3 C=uCurC.rgb*at*exp(-dot(P.xy-vec2(.95,.25),P.xy-vec2(.95,.25))*.13);
  // the window is wide, so its light wraps a little even before scattering
  float dk=max(dot(Nd,L)*.86+.14,0.),dcu=max(dot(Nd,cl),0.);
  vec3 am=(envL(Nd,8.)*.62+envL(Nd,6.5)*.30)*.30+vec3(.008,.009,.014);
  vec3 E=(K*dk*sh+C*dcu*sc)/PI+am*ao;
  E+=vec3(.34,.27,.24)*K*(.16+(S==0?.16:0.)*smoothstep(1.,.3,I.y))*mar/PI; // light carried through thin wet tissue
  // light the iris throws on its own lids
  vec3 ic=uGaze.xyz*.86-P;float i2=dot(ic,ic);ic/=sqrt(i2);E+=uEm*(sat(dot(Nd,ic)*.7+.3)*mix(.35,1.,mar)*.050/(i2+.05))*smoothstep(1.3,.4,sqrt(i2));
  // smudged metallic liner along the upper lid
  float ln=S==0?smoothstep(.022,.036,e)*smoothstep(.175+.07*vn(vec2(U.x*7.,2.)),.060,e+.035*(fbm(U*vec2(24.,60.))-.5))*smoothstep(-1.30,-1.05,U.x)*(1.-mar):0.;ln=sat(ln*1.25);ln*=mix(.62+.5*fbm(U*vec2(70.,110.)),1.,ln*ln);ln=sat(ln*(1.-.28*vn(U*vec2(420.,390.))));
  a=mix(a,vec3(.045,.045,.052),ln*.85);
  vec3 dif=a*E*ao*cao;
  // sharp surface reflection: an oily lobe and a dry one, both from the room itself
  float oil=mix(m.a,1.,wet),r1=calmR(Nd,mix(mix(.54,.38,oil)+.10*cs*(.5+n.z*.6),.17,wet)),r2=calmR(Nd,mix(.66,.30,wet)),nv=facing(Nd,V);vec3 R=reflect(-V,Nd);
  float f1=.028+.972*pow(1.-nv,5.)*mix(.35,.9,wet),so=mix(cao*cao,1.,wet)*ao,win=mix(.16,1.,sh);
  so*=mix(1.,.62,cs*(1.-wet));vec3 sp=(env(R,mix(1.5,6.6,sqrt(r1)))*mix(.05+.34*oil*oil,1.0,wet)+env(R,mix(2.,7.4,sqrt(r2)))*.40)*f1*mix(2.3,2.0,wet)*win*so;
  sp+=C*sc*so*(spec(Nd,V,cl,r1,.028)*(.25+.5*oil)+spec(Nd,V,cl,r2,.028)*.5);
  sp=mix(min(sp,vec3(2.2)),sp,wet);sp*=1.+1.2*film;
  if(ln>.01){float g1_=h21(floor(U*900.)),g2=h21(floor(U*900.)+7.);vec3 ng=normalize(Nd+.55*(T*(g1_-.5)+B*(g2-.5)));sp=mix(sp,envL(reflect(-V,ng),4.6)*vec3(.62,.63,.68)*(.10+.9*step(.80,h21(floor(U*700.)+3.)))*.8*win*ao,ln*.85);}
  if(met>.003){ // plates: worn chrome and matte black, grime in every recess
    float cr=ik.r,cv_=sat(ik.g),gr=sat(cv_+.45*smoothstep(.45,.75,fbm(U*5.))*(1.-.4*cr)+.30*smoothstep(.55,.8,fbm(U*21.))),sm=fbm(U*9.+3.);
    float ro=calmR(Nd,mix(.46+.12*sm,.10+.26*smoothstep(.35,.7,sm)+.10*fbm(U*60.),cr));ro=mix(ro,.7,gr*.55);vec3 F0=mix(vec3(.050),vec3(.60,.61,.64),cr);float wr=smoothstep(.55,1.2,length(im.xy))*smoothstep(.35,.65,fbm(U*17.));F0=mix(F0,vec3(.50,.49,.48),wr*(1.-cr)*.75);F0*=1.-.72*gr;
    vec3 al=mix(vec3(.020,.021,.024),vec3(.012),cr)*(1.-.5*gr)+vec3(.020,.014,.010)*gr;float yl=smoothstep(.2,.45,ik.a)*step(ik.a,.75);al=mix(al,vec3(.62,.50,.012),yl);F0=mix(F0,vec3(.045),yl);
    float oc=mix(1.,.10,sat(ik.g*1.1));vec3 Rm=reflect(-V,Nd);vec3 M=al*E*1.4+env(Rm,mix(.6,7.,sqrt(ro)))*(F0+(1.-F0)*pow(1.-facing(Nd,V),5.)*(1.-ro)*.7)*1.35*mix(.45,1.,max(sh,sc))+K*sh*spec(Nd,V,L,max(ro,.24),1.)*F0*.5+C*sc*spec(Nd,V,cl,max(ro,.24),1.)*F0*.5;
    float led=step(.75,ik.a);M=M*oc+vec3(1.,.82,.05)*led*(.8+1.1*smoothstep(-.2,.6,sin(uCam.w*1.9)));sp=mix(sp,M,met);dif*=1.-met;a=mix(a,al,met);}
  if(dr>.01){ // a bead of rain: lens, mirror and little spotlight at once
    float f=.02+.98*pow(1.-facing(Nw,V),5.);vec3 mir=env(reflect(-V,Nw),.8)*f;vec3 thr=env(normalize(vec3(-rn.xy*1.5,.55)),2.2)*.055*smoothstep(.2,1.2,length(rn.xy));
    float cs1=pow(sat(dot(normalize(vec3(-rn.xy,.6)),L)),6.),cs2=pow(sat(dot(normalize(vec3(-rn.xy,.6)),cl)),6.);dif*=1.-.35*dr*smoothstep(.6,1.6,length(rn.xy));dif+=a*(K*sh*cs1+C*sc*cs2)*.55*dr*(1.-met);sp=mix(sp,sp*mix(.25,.55,met)+mir*1.6+thr+met*env(normalize(vec3(-rn.xy*1.9,.6)),1.5)*mix(.08,.55,ik.r),dr);}
  float cov=(1.-met)*(1.-.88*ln);o=vec4(enc(sp),P.z);dO=vec4(dif*cov,cov);}`;
const FS_LASH=`in vec3 P,T;in vec3 W;in vec2 U;flat in vec3 K;layout(location=0) out vec4 o;layout(location=1) out vec4 dO;
void main(){vec3 V=normalize(uCam.xyz-P),t=normalize(T);float s=clamp(U.y,-1.,1.);
  vec3 F=normalize(cross(W,t));if(dot(F,V)<0.)F=-F;vec3 N=normalize(W*s+F*sqrt(max(1.-s*s,0.)));
  // cuticle scales, visible only up close
  float sc_=fract(U.x*150.+s*s*1.6+K.x*7.+.3*vn(vec2(U.x*300.,s*3.)));t=normalize(t+N*(.10*(sc_-.5)));
  float tip=smoothstep(.45,1.,U.x);vec3 a=mix(vec3(.021,.0125,.0080),vec3(.052,.029,.0165),K.x);vec3 tr=mix(vec3(.030,.013,.0055),vec3(.20,.105,.052),tip);
  float sh=shadowKh(P,N*.5),sc=shadowCh(P,N*.5);vec3 L=uKey.xyz,k=uKeyC.rgb*uKey.w*sh,c=(a*.5+tr*.10)*(envL(N,8.)*2.+.01);
  float tv=dot(t,V),cv=sqrt(max(1.-tv*tv,0.)),tl=dot(t,L),cL=sqrt(max(1.-tl*tl,0.));
  float r=pow(sat(cL*cv-tl*tv+.055),70.),trt=pow(sat(cL*cv-tl*tv-.035),16.),tt=pow(sat(dot(-V,L)*.5+.5),2.)*(1.-abs(s)*.4);
  c+=k*(a*cL*(.30+.70*sat(dot(N,L)))/1.2+vec3(.020)*r+tr*.45*trt+tr*tt*.55*mix(.15,1.,tip));
  vec3 cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);tl=dot(t,cl);cL=sqrt(max(1.-tl*tl,0.));r=pow(sat(cL*cv-tl*tv+.055),70.);trt=pow(sat(cL*cv-tl*tv-.035),16.);
  c+=uCurC.rgb*uCur.w/(d2+.12)*sc*(a*cL*(.3+.7*sat(dot(N,cl)))/1.2+vec3(.018)*r+tr*.45*trt);
  c+=envL(reflect(-V,N),4.2)*(.035+.20*pow(1.-max(dot(N,V),0.),4.))*mix(.35,1.,sh);
  float fo=step(.945,K.x);if(fo>.5){float tp=smoothstep(.93,.985,U.x);c+=mix(vec3(.10,.85,1.),vec3(1.),.25)*(tp*7.+.10+.9*exp(-pow((U.x-fract(uCam.w*.22+K.y)*1.5)*9.,2.)));}
  o=vec4(enc(c*smoothstep(-.02,.06,U.x+.02)),P.z);dO=vec4(0);}`;
const FS_FUZZ=`uniform sampler2D tI;in vec3 P,N;in vec2 U;flat in float K;layout(location=0) out vec4 o;layout(location=1) out vec4 dO;
void main(){vec3 L=uKey.xyz,cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);float s=shadowKh(P,N),sc=shadowCh(P,N);
  vec3 a=mix(vec3(.17,.115,.080),vec3(.36,.270,.200),K);
  vec3 c=a*(uKeyC.rgb*uKey.w*s*sat(dot(N,L)*.6+.4)+uCurC.rgb*uCur.w/(d2+.12)*sc*sat(dot(N,cl)*.6+.4)+envL(N,8.))/PI*1.15;float mi=texture(tI,.5+vec2(P.x,P.y)/DU).z;if(mi>.3)discard;
  o=vec4(enc(c),P.z);dO=vec4(0);}`;

// ---------- the implanted eye ----------
const FS_GLOBE=`in vec3 P;
#ifdef FLOOR
in vec3 N;in vec2 U;
#endif
layout(location=0) out vec4 o;layout(location=1) out vec4 dO;
uniform sampler2D tIC,tIN,tVe,tMir,tHud;uniform vec4 uMode,uRing; // mode, previous, sweep, corruption step | ring angles, refocus, lock
vec3 E2W(vec3 a){return mat3(uEye)*a;}vec3 W2E(vec3 a){return a*mat3(uEye);}
float sph(vec3 ro,vec3 rd,vec3 c,float r){vec3 q=ro-c;float b=dot(q,rd),h=b*b-dot(q,q)+r*r;return h<0.?-1.:-b-sqrt(h);}
const float IR=.505;const vec3 CC=vec3(0,0,.445);
vec2 irisUV(vec2 p,out float rho){
  float r=length(p),pu=uPup.x;float a=atan(p.y,p.x);
  pu*=1.+.016*sin(a*3.+1.)+.010*sin(a*7.+2.);rho=(r-pu)/(IR-pu);
  float k=mix(1.25,.80,sat((uPup.x-.09)/.25));float q=rho>0.?pow(rho,k):rho;return .5+.5*p/max(r,1e-4)*mix(.2,1.,q);}
void main(){
  vec3 roW=uCam.xyz,rdW=normalize(P-uCam.xyz),ro=W2E(roW),rd=W2E(rdW);
  float tg=sph(ro,rd,vec3(0),1.),tc=sph(ro,rd,CC,.65);
  vec3 pg=ro+rd*tg,pc=ro+rd*tc;bool cor=tc>0.&&length(pc.xy)<.4925&&pc.z>.6;
  vec3 p=cor?pc:(tg>0.?pg:W2E(P));float r=length(p.xy);
  vec3 nc=normalize(p-CC),ng=normalize(p),n=normalize(mix(nc,ng,smoothstep(.435,.585,r)));
  n=normalize(n+ng*.0-normalize(vec3(p.xy,0.)+1e-5)*.16*exp(-pow((r-.51)/.035,2.))); // limbal sulcus
  vec3 pw=E2W(p),nw=E2W(n),V=-rdW;
#ifdef FLOOR
  pw=P;p=W2E(P);r=length(p.xy);if(p.z<0.)r=1.4;nw=normalize(N);float tisM=smoothstep(-.955,-1.09,P.x+.05*sin(P.y*9.)),cor2=smoothstep(.90,1.04,P.x);
#else
  float tisM=smoothstep(-.955,-1.09,pw.x+.05*sin(pw.y*9.)),cor2=smoothstep(.90,1.04,pw.x);
#endif
  float lim=smoothstep(.4935,.512,r+.004*(fbm(p.xy*7.+3.)-.5));
#ifdef FLOOR
  lim=1.;
#endif
  float ex=clamp(pw.x*1.115,XM,XL),eU=edgeU(ex)-pw.y*1.115,eL=pw.y*1.115-edgeL(ex);
  // occlusion from lids and lash curtain
  float ao=max(scleraO(pw),.60*tisM);
  float sh=mix(shadowK(pw,nw),1.,.30*tisM),sc=shadowC(pw,nw);
  vec3 K=uKeyC.rgb*uKey.w,cl=uCur.xyz-pw;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 CL=uCurC.rgb*uCur.w/(d2+.12);
  // ---- sclera ----
  float ph=acos(clamp(normalize(p).z,-1.,1.));vec2 ve=.5+.5*normalize(p.xy+1e-6)*ph/1.75;
  vec3 col=vec3(0);vec4 v0=texture(tVe,ve);vec2 px=vec2(length(dFdx(P.xy)),length(dFdy(P.xy)));
  if(lim>.0){
    float irr=uPup.y,pul=1.+.10*uMisc.y;
    vec3 a=mix(vec3(.150,.152,.160),vec3(.225,.228,.235),fbm(p.xy*2.4+3.))*(.38+.85*fbm(p.xy*4.+1.))*(.80+.42*fbm(p.xy*9.));a=mix(a,vec3(.20,.18,.175),.45*smoothstep(.70,1.,abs(p.x)));
    vec3 pink=mix(vec3(.60,.355,.300),vec3(.585,.300,.245),smoothstep(-1.10,-1.22,pw.x));pink*=(.84+.34*fbm(pw.xy*19.))*.52;
    float vf=1.-.75*smoothstep(-.88,-1.02,pw.x),deep=v0.g*vf,fine=v0.r*vf,cap=0.;
    float bed=.10*smoothstep(.62,1.02,abs(pw.x))+.05*fbm(p.xy*2.3+5.); // diffuse flush toward the corners
    a*=exp(-(deep*vec3(.5,.5,.45)*.6+vec3(0.)*fine*pul+bed*vec3(.10,.95,.90)*(1.+3.*irr)));
    a=mix(a,a*vec3(1.,.70,.66),irr*.45);
    a=mix(a,vec3(.050,.052,.058),.8*smoothstep(.600,.500,r)*(1.-tisM));
    pink*=exp(-vec3(.08,.9,.85)*.5*smoothstep(.45,.75,fbm(pw.xy*vec2(11.,17.)+7.)));
    a=mix(a,pink,tisM);a=mix(a,mix(a,vec3(.24,.17,.16),.6),cor2);
    vec3 nb=normalize(nw+.05*vec3(vn(p.xy*26.)-.5,vn(p.xy*26.+9.)-.5,0.)+tisM*.30*vec3(vn(pw.xy*95.)-vn(pw.xy*95.+vec2(.4,0.)),vn(pw.xy*95.)-vn(pw.xy*95.+vec2(0.,.4)),0.));
    vec3 wr=vec3(.50,.36,.30);
    vec3 d1=max((dot(nb,uKey.xyz)+wr)/(1.+wr),0.),dd=max((dot(nb,cl)+wr)/(1.+wr),0.);
    vec3 s3=vec3(mix(sh,sqrt(sh),.6),mix(sh,sqrt(sh),.25),mix(sh,sqrt(sh),.2)),c3=vec3(mix(sc,sqrt(sc),.6),mix(sc,sqrt(sc),.25),sc);
    vec3 ao3=pow(vec3(ao),vec3(.90,1.03,1.06));
    col=a*(d1*s3*K/PI+dd*c3*CL/PI+envL(nw,8.)*.40+.008)*ao3;
    // hair-thin light guides in place of veins; packets of light run toward the iris
    float eph=v0.b,pk=exp(-pow((fract(eph*1.35-uCam.w*.155+3.*h11(floor(ve.y*9.)))-.5)*17.,2.));col+=mix(vec3(.10,.72,.95),uEm*.9+.05,.45)*fine*(.055+1.9*pk*smoothstep(0.,.15,eph))*mix(.35,1.,ao)*(1.-tisM);
  }
  // ---- through the cornea ----
  if(lim<1.){
    vec3 rr=refract(rd,nc,1./1.376);const float DR=.495;float pr=uPup.x/DR;vec3 ic=vec3(0);
    #define AT(ZZ) (p+rr*((ZZ-p.z)/rr.z)).xy/DR
    vec2 q=AT(.846);float R=length(q);q=AT((.836+.022*R*R));R=length(q);float an=atan(q.y,q.x);vec2 qd=vec2(cos(an),sin(an));
    vec3 gk=K*sh,gc=CL*sc;
    // ---- micro-display: thousands of cells strung along fibre paths ----
    float t=uCam.w,rn_=sat((R-pr)/(.905-pr));int cm=int((rn_<uMode.z?uMode.x:uMode.y)+.5);
    float fl=an+.055*(fbm(qd*3.1+R*2.4)-.5)*2.+.018*sin(R*26.+an*7.)+.012*(vn(vec2(an*22.,R*11.))-.5);vec2 qg=q;
    if(cm==3){float st=floor(uMode.w),bl_=floor(R*13.),h=h21(vec2(bl_,st));float on=step(.62,h);fl+=on*(h21(vec2(bl_,st+3.))-.5)*.55;qg=rot(on*(h-.8)*1.4)*q;}
    float n=R<.50?380.:R<.72?560.:740.,rows=104.;vec2 cc=vec2(fl/6.2831853*n,R*rows);cc.x+=.5*step(.5,fract(floor(cc.y)*.5));vec2 id=vec2(mod(floor(cc.x),n),floor(cc.y)),cf=fract(cc)-.5;
    vec2 cp=(q/max(R,1e-4))*((id.y+.5)/rows);float sr=sat((length(cp)-pr)/(.93-pr));vec2 iu=.5+.5*normalize(qg+1e-5)*mix(.2,1.,sr);vec3 pat=textureLod(tIC,iu,2.).rgb;float ph_=textureLod(tIN,iu,2.).w,lu=dot(pat,vec3(.34));
    float h=h21(id+17.),BB=pow(sat(lu*1.72),2.7)*(.45+1.1*ph_)*(.55+.9*h);BB*=mix(1.,.30,step(h21(id+5.),.09));float dead=step(.030,h21(id+9.));BB*=.94+.06*sin(t*(1.+3.*h)+h*40.);
    vec3 cv=vec3(0);
    if(cm==0){cv=mix(vec3(.0,.20,.34),vec3(.030,.66,1.),sat(BB*1.5))*BB*1.45*mix(1.25,.70,sr)+vec3(.35,.9,1.)*pow(BB,3.)*.9*step(.90,h);}
    else if(cm==1){float T=sat(-.03+.52*fbm(cp*3.4+vec2(t*.10,-t*.07))+.42*(1.-length(cp))+.35*(BB-.3)+.10*sin(t*.6+length(cp)*6.));cv=mix(vec3(.03,.02,.22),vec3(.50,.03,.42),smoothstep(.12,.42,T));cv=mix(cv,vec3(1.,.23,.04),smoothstep(.40,.64,T));cv=mix(cv,vec3(1.,.78,.20),smoothstep(.62,.88,T));cv*=(.25+1.3*BB+.5*T)*1.0;}
    else if(cm==2){float sw=fract(t*.23),r0=length(cp),a0=atan(cp.y,cp.x);cv=vec3(.02,.42,.52)*BB*.85+vec3(.25,.95,1.)*exp(-pow((r0-mix(pr,.92,sw))*30.,2.))*.9*(1.-sw*.5);
      float br=step(abs(r0-.66),.012)*step(.62,abs(cos(a0*2.+uRing.x*.5)))+step(abs(r0-.80),.008)*step(.25,fract(a0*7.6394));cv+=vec3(.75,1.,1.)*br*1.5;float ln_=step(abs(sin(a0+.785)),.012/max(r0,.1))*step(.70,r0)*step(r0,.88);cv+=vec3(1.,.10,.30)*ln_*2.2;}
    else if(cm==3){float st=floor(uMode.w),b=h21(vec2(floor(R*13.),st+7.)),d=h21(vec2(floor(id.x/n*26.),floor(id.y/5.))+st);cv=mix(vec3(.05,.75,.95),b>.55?vec3(1.,.06,.38):vec3(.35,1.,.45),.85*step(.35,b))*BB*1.25;cv*=mix(1.,.06,step(.80,d));cv+=vec3(.8,.95,1.)*.35*step(.965,h21(id+st*13.));}
    cv*=dead;float ed=exp(-pow((rn_-uMode.z)*26.,2.))*step(uMode.z,.999)*step(.001,uMode.z);cv+=vec3(.5,.95,1.)*ed*1.2*(.3+BB);
    float pxx=max(px.x,px.y)/DR,cw=6.2831853*R/n,det=smoothstep(.75,.28,pxx/cw);vec2 aw=vec2(pxx/cw,pxx*rows)*.75;float cd_=length(max(abs(cf)-vec2(.29),0.))-.085,aa_=max(aw.x,aw.y),ce=smoothstep(aa_,-aa_,cd_);float fine_=smoothstep(.10,.045,pxx/cw),bars=1.-.30*fine_*smoothstep(.10,.05,abs(fract(cf.x*3.+.5)-.5))-.10*fine_*smoothstep(.06,.03,abs(cf.y));float mk=mix(.50,ce*(.74+.48*smoothstep(.46,.0,length(cf)))*bars,det);
    ic=vec3(.010,.011,.013)*(gk+gc+.15)+vec3(.010,.011,.013)*det*(1.-ce)*(gk+gc)*(.4+smoothstep(.02,.0,abs(cd_-.045)))+cv*mk*1.35;
    ic*=smoothstep(.915,.895,R)*mix(1.,.72,smoothstep(.62,.9,R));
    // ---- two segmented rings ----
    for(int k=0;k<2;k++){vec2 g=AT((k==0?.866:.880));float r1=length(g),a1=atan(g.y,g.x)-(k==0?uRing.x:uRing.y),c0=k==0?.932:.984,hw=k==0?.0155:.0190,ns=k==0?9.:14.;float s=abs(r1-c0)-hw,sg=abs(fract(a1/6.2831853*ns)-.5)/ns*6.2831853*r1;float gp=k==0?.012:.007;
      float mu=smoothstep(pxx,-pxx,s)*smoothstep(-pxx,pxx,sg-gp*(1.+step(.7,fract(floor(a1/6.2831853*ns)*.37))));vec2 gd=g/max(r1,1e-4);float bv=clamp((r1-c0)/hw,-1.,1.);vec3 ne=normalize(vec3(gd*bv*abs(bv)*.75,1.));float nt=smoothstep(.0022,.0008,abs(fract(a1/6.2831853*ns*8.)-.5)/ns/8.*6.2831853*r1)*step(bv,-.1);
      vec3 nm=normalize(E2W(ne)),Rg=reflect(rdW,nm);float gr=fbm(vec2(a1*9.,r1*160.));vec3 mc=env(Rg,2.2+2.*gr)*vec3(.58,.59,.62)*(.55+.6*gr)+(gk*spec(nm,V,uKey.xyz,.30,.6)+gc*spec(nm,V,cl,.30,.6))*.5+uEm*.030;mc*=1.-.75*nt;ic=mix(ic*(1.-.65*smoothstep(.020,.0,s)),mc,mu);}
    // ---- the pupil is a lens barrel ----
    float pe=smoothstep(pxx,-pxx,R-pr);if(pe>0.){float fo=uRing.z;vec3 L_=vec3(.0012,.0013,.0018);
      vec2 g1=AT(.842),g2=AT((.77+.02*fo)),g3=AT((.66-.05*fo)),g4=AT(.52);float r1=length(g1)/pr,r2=length(g2)/pr,r3=length(g3)/pr,r4=length(g4)/pr;
      float ap=0.;for(int i=0;i<7;i++){float a=6.2831853*float(i)/7.+.4+fo*.35;ap=max(ap,dot(g4/pr,vec2(cos(a),sin(a))));}float ar=.30-.07*fo;L_+=(gk+gc+.1)*.010*smoothstep(ar-.01,ar+.01,ap)*(.6+.5*sin(atan(g4.y,g4.x)*7.+ap*9.))*step(r4,.80);L_+=vec3(.03,.05,.07)*smoothstep(ar,ar-.05,ap)*.25;
      for(int i=0;i<3;i++){float rk=i==0?r1:i==1?r2:r3,rd_=i==0?.965:i==1?.80:.62;vec2 gk_=i==0?g1:i==1?g2:g3;float e_=smoothstep(.020,.0,abs(rk-rd_));vec3 nm=normalize(E2W(normalize(vec3(-gk_/max(length(gk_),1e-3)*.8,1.))));L_+=e_*(envL(reflect(rdW,nm),4.)*.16+.004);}
      // coated glass: each surface throws back a small tinted picture of the street
      vec3 e1=env(reflect(rdW,normalize(E2W(normalize(vec3(g1/pr*.62,1.))))),1.6),e2=env(reflect(rdW,normalize(E2W(normalize(vec3(-g2/pr*.85,1.))))),2.2),e3=env(reflect(rdW,normalize(E2W(normalize(vec3(g3/pr*1.25,1.))))),2.6);
      L_+=e1*vec3(.62,.12,.42)*.050*smoothstep(1.,.93,r1)+e2*vec3(.75,.05,.55)*.060*smoothstep(.80,.74,r2)+e3*vec3(.20,.42,.30)*.045*smoothstep(.62,.56,r3);L_+=vec3(.30,.02,.20)*.030*smoothstep(.2,1.,r1)*smoothstep(1.,.9,r1);
      ic=mix(ic,L_,pe);}
    // ---- readout floating between glass and iris ----
    if(p.z>1.002){vec3 hp=p+rr*((1.0-p.z)/rr.z);vec2 hu=hp.xy/.68+.5;if(max(abs(hu.x-.5),abs(hu.y-.5))<.5){vec4 hd=textureLod(tHud,hu,0.);ic+=mix(vec3(.45,.95,1.),uEm*1.1+.12,.45)*hd.a*.62;}}
    col=mix(ic*mix(.30,1.,smoothstep(-.02,.20,eU)),col,lim);
  }
  // ---- tear film ----
  float ctr=smoothstep(uPup.x*1.2,uPup.x*.6,length(W2E(uCam.xyz+uCamF.xyz*7.2).xy)),gz=1.-.90*sat(uPup.w)*ctr;
  float wet=uPup.z,hx=(.0205+.007*(vn(vec2(pw.x*5.,2.))-.5)+.004*(vn(vec2(pw.x*17.,4.))-.5))*(1.+.7*wet),me=sat(1.-(eL-.004)/hx),mu=sat(1.-(eU-.004)/(hx*.6));
  float mL=me*me*(3.-2.*me)*smoothstep(1.05,.85,abs(pw.x+.1)),mU=mu*mu*smoothstep(1.05,.85,abs(pw.x+.1));
  float ti=max(lim,tisM);
  vec2 dn=vec2(vn(p.xy*15.+uCam.w*.12)-.5,vn(p.xy*15.+50.-uCam.w*.10)-.5)*mix(.007,.040,ti)+vec2(vn(p.xy*52.)-.5,vn(p.xy*52.+20.)-.5)*mix(.0012,.012,ti)+vec2(vn(p.xy*190.)-.5,vn(p.xy*190.+20.)-.5)*mix(.0003,.006,ti);
  dn+=tisM*.26*vec2(vn(pw.xy*95.)-vn(pw.xy*95.+vec2(.4,0.)),vn(pw.xy*95.)-vn(pw.xy*95.+vec2(0.,.4)));
  dn.y+=mL*(.20*(vn(vec2(pw.x*22.,uCam.w*.1))-.5)+.16*(vn(vec2(pw.x*61.,3.))-.5));
  vec3 nf=normalize(nw+E2W(vec3(dn,0.))+vec3(0,1,.25)*mL*1.25-vec3(0,1,-.2)*mU*.8);
  vec3 R=reflect(rdW,nf);float fr=.024+.976*pow(1.-facing(nf,V),5.);
  // same lashes, seen from the cornea
  vec3 A0=E2W(vec3(0,0,1.10)),mq=pw+R*.42-A0;vec3 md=normalize(mq);vec4 mr=vec4(0);{vec2 mu2=vec2(-md.x,md.y)/max(1.+md.z,.4)/1.8;if(max(abs(mu2.x),abs(mu2.y))<1.)mr=textureLod(tMir,.5+.5*mu2,mix(mix(.5,2.5,lim),5.5,tisM));}
  float lodE=mix(mix(.0,3.3,lim),4.9,tisM);vec3 rf=env(R,lodE)*2.7;rf=rf*(1.-mr.a)+mr.rgb;
  float br=mix(1.,smoothstep(.25,.62,vn(vec2(pw.x*13.,7.))*.6+.4*vn(vec2(pw.x*41.,1.))),mL); // the tear line breaks up
  col+=gz*rf*fr*mix(1.,.80,ti)*mix(.45,1.,smoothstep(-.02,.10,eU))*br*(1.-.35*tisM);
  col+=K*sh*spec(nf,V,uKey.xyz,calmR(nf,.22),.03)*.35*lim*(1.-tisM);
  dO=vec4(0);
  o=vec4(enc(col),mix(.86,pw.z,ti));}`;

// ---------- one rainy street, traced into a cubemap; it lights the face and shows in the eye ----------
const STREET=`uniform mat3 uFace;
// signs are plain rectangles: x wall side, centre y,z, half h,w. colour, pattern seed
struct Hit{vec3 c;float a,t;};
float glyphs(vec2 u,float s){ // pictograms with no alphabet behind them: rings, stacked bars, dots, a wave
  vec2 g=vec2(1.,4.),c=floor(u*g),f=fract(u*g)-.5;float id=h21(c+s*7.),d=9.;f*=1.12;
  if(id<.24)d=min(abs(length(f)-.32),length(f)-.03);
  else if(id<.48){for(int i=0;i<3;i++){float y=(float(i)-1.)*.24,w=.12+.24*h11(id*31.+float(i)*3.);d=min(d,length(vec2(max(abs(f.x-(.36-w)*(id>.36?1.:-1.))-w,0.),f.y-y)));}}
  else if(id<.68)d=min(abs(length(f+vec2(0.,.22))-.52)+step(f.y,-.10)*.5,length(vec2(max(abs(f.x)-.34,0.),f.y+.28)));
  else if(id<.86)d=min(length(vec2(max(abs(f.x)-.36,0.),f.y-.10*sin(f.x*13.)-.16)),length(vec2(max(abs(f.x)-.36,0.),f.y-.10*sin(f.x*13.)+.18)));
  else{vec2 q=vec2(abs(f.x)-.19,abs(f.y)-.19);d=abs(length(q)-.085);}
  return d;}
vec4 facade(vec2 p,float side,float z0){ // y up, z along the street
  float b=floor(p.y/7.+side*3.1),id=h11(b*3.7+side*11.+z0),top=9.+13.*id;vec3 c=vec3(0);if(p.x>top)return vec4(0,0,0,0);
  vec2 w=vec2(p.y*(.55+.3*id),p.x*(.62+.2*id)),i=floor(w),f=abs(fract(w)-.5);float r=h21(i+b*9.+side*5.);
  vec3 wall=vec3(.012,.013,.017)*(.6+.8*fbm(p*1.7+b));wall+=vec3(.05,.008,.03)*exp(-abs(p.x-3.)*.35)*step(side,0.)+vec3(.004,.03,.04)*exp(-abs(p.x-3.)*.35)*step(0.,side);
  float on=step(.66,r)*step(f.x,.36)*step(f.y,.33);vec3 wc=r>.93?vec3(.35,.75,1.):vec3(1.,.62,.30);c=wall+wc*on*(.25+1.5*fract(r*17.))*(.6+.4*step(.08,abs(f.x-.18)))*(1.-.5*step(p.x,2.9));
  // shopfronts at street level, broken by mullions and people's shadows
  if(p.x<2.7){float sh=h11(floor(p.y/3.3)+side*7.);vec3 sc=sh>.6?vec3(1.,.70,.40):sh>.3?vec3(.45,.85,1.):vec3(1.,.35,.55);c+=sc*(.35+1.3*vn(vec2(p.y*2.,p.x*1.5+sh*9.)))*step(.09,abs(fract(p.y/1.65)-.5))*step(.35,p.x)*step(.28,sh)*.85;}
  return vec4(c,1.);}
vec4 trace(vec3 o,vec3 d,out float t){ // rgb, amount of the unreliable sign
  float a=0.;vec3 c=vec3(0);t=1e4;
  // sky: low cloud holding the city's colour
  float up=max(d.y,0.);c=mix(vec3(.060,.030,.055),vec3(.006,.010,.018),smoothstep(0.,.55,up))*(.7+.7*fbm(d.xz/(up+.25)*.9))+vec3(.018,.05,.06)*exp(-up*7.)*(.5+.5*d.x)+vec3(.10,.02,.05)*exp(-up*7.)*(.5-.5*d.x);
  float tw=d.x>0.?(6.2-o.x)/max(d.x,1e-4):(-6.2-o.x)/min(d.x,-1e-4);vec3 q=o+d*tw;float side=sign(d.x);
  if(q.y>0.&&abs(q.z)<90.){vec4 f=facade(q.yz,side,step(0.,q.z)*5.);if(f.a>.5){float fg=exp(-tw*.022);c=mix(c,f.rgb,fg);c+=(side<0.?vec3(.10,.014,.06):vec3(.012,.07,.09))*(1.-fg)*.5;t=tw;}}
  // signs hang proud of the walls
  for(int i=0;i<9;i++){float f=float(i),s=i==0?-1.:i==1?1.:(h11(f*3.3)>.5?1.:-1.),X=s*5.5,z=i==0?6.2:i==1?5.2:(h11(f*7.1)-.30)*46.,y=i==0?3.9:i==1?3.7:2.8+5.5*h11(f*5.3),hh=i==0?1.75:i==1?1.55:.5+1.5*h11(f*9.),ww=i==0?.80:i==1?1.0:.25+.7*h11(f*11.);
    float ts=(X-o.x)/(abs(d.x)<1e-4?1e-4:d.x);if(ts<0.||ts>t)continue;vec3 h=o+d*ts;vec2 l=vec2((h.z-z)*-s/ww,(h.y-y)/hh);float g=exp(-max(max(abs(l.x)-1.,0.)*ww,max(abs(l.y)-1.,0.)*hh)*2.6);
    vec3 sc=i==0?vec3(1.,.07,.70):i==1?vec3(.06,.80,1.):h11(f*13.)>.72?vec3(1.,.62,.24):h11(f*13.)>.36?vec3(.95,.10,.40):vec3(.12,.70,1.);
    float e;if(max(abs(l.x),abs(l.y))<1.){float k=glyphs(l*vec2(.5,.5)+.5,f+2.);float tb=smoothstep(.075,.045,k),ed=smoothstep(.90,.94,max(abs(l.x),abs(l.y)))*smoothstep(1.,.97,max(abs(l.x),abs(l.y)));e=.55+9.5*tb+8.*ed;t=ts;c=vec3(0.);}else e=g*.30;
    if(i==1)a+=e;else c+=sc*e*(i==0?1.35:.9);}
  // street lamps, warm and few
  for(int i=0;i<5;i++){float f=float(i);vec3 lp=vec3(i%2==0?4.6:-4.6,5.6,-7.+f*-9.+(i>2?62.:0.));vec3 v=lp-o;float b=dot(v,d);if(b>0.&&b<t+3.){float m=length(v-d*b);c+=vec3(1.,.56,.22)*(26.*smoothstep(.20,.10,m)+.55*exp(-m*1.6));}}
  return vec4(c,a);}
void main(){}
`;
const FS_STREET=STREET.replace('void main(){}\n','')+`uniform int uI;in vec2 v;out vec4 o; // 0 what is seen directly, 1..5 one blurred bounce off the wet road each, added up
void main(){vec3 d=normalize(uFace*vec3(v*2.-1.,1.)),e=vec3(0.,1.6,0.),ro=e,rd=d;float w=1.,t;vec3 g=e-d*(e.y/min(d.y,-1e-4));bool gr=d.y<-.003&&abs(g.x)<6.2;
  if(gr){if(uI==0){o=vec4(vec3(.006,.006,.008)*(1.+vn(g.xz*30.))+vec3(.22)*smoothstep(.10,.06,abs(abs(g.x)-.12))*step(.5,fract(g.z*.18))*.06,0.);return;}
    float pud=smoothstep(.46,.58,fbm(g.xz*.55+3.)),rg=mix(.16,.012,pud),i=float(uI-1);vec3 n=normalize(vec3((vn(g.xz*7.)-.5)*rg,1.,(vn(g.xz*vec2(7.,2.)+9.)-.5)*rg*2.2));
    ro=g+vec3(0.,.01,0.);rd=reflect(d,normalize(n+vec3((h11(i+g.x)-.5)*rg*.5,0.,(i-2.)*rg*.75)));w=(.05+.95*pow(1.-max(-d.y,0.),4.))*.2;}
  else if(uI>0)discard;
  vec4 c=trace(ro,rd,t)*w;o=vec4(min(c.rgb,vec3(60.)),min(c.a,60.));}`;
const FS_BG=`/*fast*/in vec2 v;out vec4 o;
// the street behind the head, thrown far out of focus: every lamp and window becomes an oval disc
void main(){vec2 q=(v-.5)*vec2(uRes.x/uRes.y,1.)*(1./max(uCamR.w*4.2,.02))*.30+vec2(uCamF.x,uCamF.y)*-1.2;q=(v-.5)*vec2(uRes.x/uRes.y,1.);
  vec2 sh=vec2(dot(uCamF.xyz,vec3(1,0,0)),uCamF.y)*2.2;q+=sh;vec3 c=mix(vec3(.010,.012,.022),vec3(.022,.012,.020),smoothstep(-.5,.5,q.y))*(.6+.8*fbm(q*2.1+4.));
  c+=vec3(.012,.045,.055)*exp(-pow((q.x-.9)*2.2,2.))*smoothstep(-.4,.3,q.y);
  for(int i=0;i<34;i++){float f=float(i);vec3 h=h13(f*2.7+3.),g=h13(f*5.1+9.);bool rf=i>=20;vec2 p=vec2(.72+h.x*.62+step(.88,h.x)*(h.y-.5),rf?-.10-.44*h.y:-.02+.56*h.y);float r=mix(.026,.066,g.x)*(g.y>.85?1.5:1.);vec2 d=(q-p)/vec2(.72,rf?1.9:1.);
    float l=length(d)*(1.+.02*sin(atan(d.y,d.x)*7.+f));float m=smoothstep(r,r*.84,l)*(.72+.38*smoothstep(r*.55,r*.97,l))*(.9+.2*vn(d*60.+f*9.));
    vec3 k=g.z<.34?vec3(1.,.55,.20):g.z<.58?vec3(1.,.07,.42):g.z<.82?vec3(.05,.70,1.):vec3(.75,.85,1.);float fl=g.z>=.58&&g.z<.70?uKeyC.w:1.;c+=k*m*fl*mix(.12,1.05,h.z*h.z)*(rf?.40:1.);}
  o=vec4(enc(c),1.);}`;
const FS_BG2=`in vec2 v;layout(location=0) out vec4 o;layout(location=1) out vec4 dO;uniform sampler2D tB;void main(){o=vec4(textureLod(tB,v,0.).rgb,uCamF.w-.8);dO=vec4(0);}`;
const VS_RAIN=`out vec2 q;out vec3 k;void main(){float f=float(gl_InstanceID)+1.;vec2 c=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)*2.-1.;q=c;vec3 h=h13(f*3.1);
  vec3 p=vec3(h.x*5.6-2.8,2.2-mod(h.y*9.+uCam.w*(4.2+2.4*h.z),4.4),h.z<.55?1.7+2.2*h.x:-1.5-3.*h.y);float b=abs(p.z-uCamF.w)*.006;vec2 s=vec2(.0010+b*.6,.085+.05*h.z);
  k=(mix(uKeyC.rgb*uKey.w*.10,uCurC.rgb*uCur.w*.022,smoothstep(-1.2,1.2,p.x))+vec3(.02))*.0016/s.x*.75;if(p.z<0.&&p.x<1.7)k*=0.;gl_Position=uVP*vec4(p+uCamR.xyz*c.x*s.x+vec3(-.05,1.,0.)*c.y*s.y,1.);}`;
const FS_RAIN=`in vec2 q;in vec3 k;out vec4 o;void main(){o=vec4(k*exp(-q.x*q.x*3.)*smoothstep(1.,.2,abs(q.y)),0.);}`;

// ---------- the implant: plates let into the brow bone and outer corner ----------
const PLATE=`float seg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,d=b-a;return length(q-d*sat(dot(q,d)/dot(d,d)));}
float rbox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
struct Im{float h,m,type,seam,scar,acc,led;}; // height, metal?, 0 matte black..1 chrome, dark gaps, scar, yellow paint, light
Im implant(vec2 p){Im r;r.acc=0.;r.led=0.;
  vec2 q=p-vec2(-.12,-.10);float a=atan(q.y,q.x),l=length(q/vec2(1.50,.93)),k=length(q/vec2(1.50*1.50,.93*.93)*1.),e=l*(l-1.)/max(k,.2); // distance outward from the orbital rim
  float wob=.020*sin(a*5.+1.)+.012*sin(a*11.);e-=wob*.6;
  float a0=-.62,a1=2.02; // from below the outer corner, up over the brow
  float wide=mix(.30,.62,smoothstep(1.25,.35,a))*smoothstep(a0-.02,a0+.35,a);float ends=min(a-a0,a1-a)*1.25;
  float notch=.055*smoothstep(.05,.02,abs(a-.92)-.07);float d=max(max(-e+notch,e-wide),-ends);d=max(d,-(e+ends*.8-.02)*.7); // <0 inside
  // three plates with hard gaps
  float g1=abs(a-1.16+.22*(e-.15))*(1.1+e),g2=abs(a+.10-.30*(e-.2))*(1.3+e),g3=a>.0&&a<1.2?abs(e-.235-.03*step(.6,a)):9.;float gap=min(min(g1,g2),g3);
  float pl=a>1.16-.22*(e-.15)?0.:a<-.10+.30*(e-.2)?2.:e>.235+.03*step(.6,a)?3.:1.;
  float in_=smoothstep(.004,-.004,d);r.m=in_;r.type=pl==0.?1.:pl==1.?0.:pl==2.?1.:.0;r.type=pl==3.?.55:r.type;
  float ed=min(-d,gap-.009);float bev=smoothstep(0.,.022,ed);r.h=in_*(.030+.030*bev)*step(.0,ed)+in_*(-.030)*smoothstep(.002,-.002,ed);r.h+=in_*(pl==1.?-.010:pl==3.?.006:0.)*bev;
  r.seam=smoothstep(.006,-.001,gap-.009)*in_;
  // milled recess and vents on the black plate, scribed lines on the chrome
  float rec=rbox(rot(-.42)*(p-vec2(1.22,.52)),vec2(.17,.055),.02);if(pl==1.){r.h-=.012*smoothstep(.004,-.004,rec);float vx=(rot(-.42)*(p-vec2(1.22,.52))).x;r.h-=.016*smoothstep(.004,-.004,rec+.018)*step(.45,fract(vx*24.));r.seam=max(r.seam,.6*smoothstep(.003,-.002,abs(rec)-.002));}
  if(pl==0.){float s1=abs(e-.085);r.h-=.0045*smoothstep(.0040,.0012,s1)*step(1.3,a);float s2=abs(e-.105);r.h-=.0045*smoothstep(.0040,.0012,s2)*step(1.3,a)*step(a,1.85);}
  // screws: countersunk, slotted, none quite aligned
  vec2 sc[7];sc[0]=vec2(-.42,.935);sc[1]=vec2(.12,.955);sc[2]=vec2(.62,.835);sc[3]=vec2(1.02,.70);sc[4]=vec2(1.475,.335);sc[5]=vec2(1.40,-.235);sc[6]=vec2(1.255,-.475);
  for(int i=0;i<7;i++){vec2 z=p-sc[i];float s=length(z);if(s<.040){float R=.0225;r.h+=in_*(-.012*smoothstep(.034,.026,s)+.010*smoothstep(R+.002,R-.003,s));z=rot(h11(float(i)+2.)*3.1)*z;r.h-=in_*.012*smoothstep(R,R-.004,s)*smoothstep(.0045,.0025,min(abs(z.x),i%3==0?abs(z.y):9.));r.seam=max(r.seam,in_*.8*smoothstep(.0035,.001,abs(s-.0265)));r.type=mix(r.type,.8,step(s,R));}}
  // socket for the data port
  vec2 pc=rot(-.10)*(p-vec2(1.545,.045));float pb=rbox(pc,vec2(.115,.072),.022);r.h=mix(r.h,-.02,smoothstep(.004,-.004,pb)*in_);r.seam=max(r.seam,smoothstep(.004,-.004,pb)*in_);
  // small acid-yellow marks: one stripe pair, one tick, a pilot lamp
  vec2 y=rot(-.80)*(p-vec2(.985,.565));float ys=step(abs(y.x),.052)*step(abs(y.y),.0075)+step(abs(y.x+.018),.034)*step(abs(y.y+.022),.0045);vec2 y2=p-vec2(1.47,-.10);ys+=step(abs(y2.x+y2.y*.3),.0055)*step(abs(y2.y),.038);r.acc=in_*min(ys,1.)*smoothstep(.36,.52,fbm(p*34.)+.10);
  r.led=in_*smoothstep(.0105,.0075,length(p-vec2(1.475,.215)));r.h-=.006*in_*smoothstep(.016,.012,length(p-vec2(1.475,.215)));
  // scar: skin pulled up to the metal, ridged and shiny
  float sw=.085+.045*fbm(vec2(a*6.,2.));r.scar=smoothstep(sw,0.,d)*smoothstep(-.012,.004,d)*smoothstep(-.35,.10,ends+.15);float ri=fbm(vec2(a*26.,d*18.));r.h+=(1.-in_)*r.scar*(.026*smoothstep(.0,.03,d)*smoothstep(sw,.02,d)+.022*(ri-.45)+.007*sin(a*120.+6.*ri)*smoothstep(.06,.02,d));
  // wear
  for(int i=0;i<7;i++){float f=float(i);vec2 z=rot(i<4?.25+.13*f:f*.83)*p*vec2(2.6+f*1.3,150.)+f*7.;z.y+=1.6*sin(z.x*.9+f);vec2 c=floor(z),w=fract(z);float o=step(.90+.012*f,h21(c+f))*smoothstep(.35,.65,vn(p*3.+f*5.));r.h-=in_*.00034*o*(.4+h21(c+f+3.))*smoothstep(.12,.02,abs(w.y-.5+.4*(w.x-.5)))*smoothstep(0.,.2,w.x)*smoothstep(1.,.7,w.x);}
  r.h+=in_*(.00012*(vn(p*42.)-.5)+.0016*(vn(p*3.1)-.5));return r;}
`;
const FS_IMPH=PLATE+`in vec2 v;layout(location=0) out vec4 o;layout(location=1) out vec4 c;void main(){Im s=implant((v-.5)*DU);o=vec4(s.h,s.m,0.,1.);c=vec4(s.type,max(s.seam,0.),s.scar,s.acc*.5+step(.5,s.led)*.5);}`;
// slopes from a baked height, so the heavy pattern code is compiled once and run once
const FS_HGRAD=`out vec4 o;uniform sampler2D tS;uniform float uK;float H(ivec2 a){return texelFetch(tS,clamp(ivec2(gl_FragCoord.xy)+a,ivec2(0),textureSize(tS,0)-1),0).r;}
void main(){vec2 g=vec2(H(ivec2(1,0))-H(ivec2(-1,0)),H(ivec2(0,1))-H(ivec2(0,-1)))*uK;vec4 c=texelFetch(tS,ivec2(gl_FragCoord.xy),0);o=vec4(clamp(g,-3.,3.),c.g,c.r);}`;
// ---------- rain on the skin: height of every bead, redrawn each frame ----------
const VS_DROP=`layout(location=0) in vec4 a;layout(location=1) in vec4 b;out vec2 q;flat out vec4 K;void main(){vec2 c=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)*2.-1.;q=c*1.25;K=vec4(a.z,b.xyz);gl_Position=vec4((a.xy+vec2(c.x,c.y*(1.+b.x))*1.25*a.z)/vec2(2.2,${RYS}),0.,1.);}`;
const FS_DROP=`in vec2 q;flat in vec4 K;out vec4 o;void main(){float st=K.y;vec2 p=q;p.y*=1.+st;p.y-=st*.35;if(p.y>0.)p.y/=1.+st*1.15;float a=atan(p.y,p.x);float r=length(p)*(1.+.07*sin(a*2.+K.z)+.05*sin(a*3.+K.w));if(r>1.)discard;
  float h=sqrt(1.-r*r);vec2 n=p/max(h,.16);o=vec4(n*.62*smoothstep(1.,.86,r)+n*.0,h*K.x*.55*30.,1.);}`;
const FS_FADE=`uniform float uK;out vec4 o;void main(){o=vec4(0.,0.,0.,uK);}`;

// ---------- GL plumbing ----------
const cv=document.querySelector('canvas');
const note=()=>{const n=document.createElement('p');n.textContent='This browser is not using your graphics card, so the live eye is paused. Turn on graphics (hardware) acceleration in the browser settings, restart the browser, and open this page again.';n.style.cssText='position:absolute;left:0;right:0;bottom:24px;margin:0 auto;max-width:34em;padding:0 16px;text-align:center;color:#fff;font:15px/1.5 system-ui,sans-serif;text-shadow:0 0 6px #000,0 1px 3px #000';document.body.append(n);};
const gl=cv.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'high-performance'});
if(!gl||!gl.getExtension('EXT_color_buffer_float')){cv.remove();note();throw new Error('WebGL 2 with float targets is not available; the still stays up.');}
gl.getExtension('OES_texture_float_linear');
const psc=gl.getExtension('KHR_parallel_shader_compile'),aniso=gl.getExtension('EXT_texture_filter_anisotropic');
const tq=gl.getExtension('EXT_disjoint_timer_query_webgl2');
const coarse=matchMedia('(pointer:coarse)').matches,calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const GPU_NAME=(()=>{const d=gl.getExtension('WEBGL_debug_renderer_info');return String(gl.getParameter(d?d.UNMASKED_RENDERER_WEBGL:gl.RENDERER)||'');})();
const LITE=coarse||/swiftshader|llvmpipe|softpipe|basic render|software/i.test(GPU_NAME);
const Q=Object.assign(LITE?{iris:2048,skin:2048,tile:1024,mir:256,cube:512,rain:1024,vein:2048,env:1024,shadow:1024,gx:300,gm:260,px:9e5,max:1}:{iris:4096,skin:4096,tile:2048,mir:512,cube:1024,rain:2048,vein:4096,env:2048,shadow:2048,gx:560,gm:380,px:2.6e6,max:1.45},self.EYE_Q||{});
Q.skin=Math.min(Q.skin,gl.getParameter(gl.MAX_TEXTURE_SIZE));
const progs=[];
// lit shaders read their noise from two small textures instead of computing it for every pixel
const NOISE_T=`uniform sampler2D tNz,tFb;
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);return textureLod(tNz,(i+f+.5)/256.,0.).r;}
float fbm(vec2 p){return textureLod(tFb,mat2(.8,.6,-.6,.8)*p/32.,0.).r;}
`;
const FS_NZ=`out vec4 o;void main(){vec2 i=floor(gl_FragCoord.xy);i-=256.*step(128.,i);o=vec4(h21(i));}`; // same lattice as vn()
const FS_FB=`in vec2 v;out vec4 o;float pn(vec2 p,float n){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  #define H(a) h21(mod(i+a,n)+n*.37)
  return mix(mix(H(vec2(0)),H(vec2(1,0)),f.x),mix(H(vec2(0,1)),H(vec2(1)),f.x),f.y);}
void main(){vec2 p=v*32.;float a=.5,s=0.,n=32.;for(int k=0;k<5;k++){s+=a*pn(p,n);p*=2.;n*=2.;a*=.5;}o=vec4(s);}`;
let _cf=null;const commonFast=()=>_cf||(_cf=COMMON.replace(/float vn\(vec2 p\)\{[^]*?\n[^]*?\}\n/,'').replace(/float fbm\(vec2 p\)\{.*\n/,'').replace('#define PI ',NOISE_T+'#define PI '));
const NZ={t:null,f:null};
function bakeNoise(){const a=prog(VS_QUAD,FS_NZ),b=prog(VS_QUAD,FS_FB);ready(a);ready(b);NZ.t=tex(256,256,gl.R16F,0,0,1);into(fbo([NZ.t]));use(a,{});quad();NZ.f=tex(1024,1024,gl.R16F,0,0,1);into(fbo([NZ.f]));use(b,{});quad();}
// big one-off textures are drawn in tiles, so the graphics card is never busy for long
function quadT(w,h,k=4){gl.enable(gl.SCISSOR_TEST);const a=Math.ceil(w/k),b=Math.ceil(h/k);for(let i=0;i<k*k;i++){gl.scissor((i%k)*a,Math.floor(i/k)*b,a,b);quad();gl.flush();}gl.disable(gl.SCISSOR_TEST);}
function prog(vs,fs){
  const fast=/shadowK\(|\/\*fast\*\//.test(fs);
  const p=gl.createProgram();
  for(const [t,s] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const h=gl.createShader(t);gl.shaderSource(h,'#version 300 es\n'+(fast&&t===gl.FRAGMENT_SHADER?commonFast():COMMON)+s);gl.compileShader(h);gl.attachShader(p,h);}
  gl.linkProgram(p);const o={p,u:null};progs.push(o);return o;
}
function ready(o){
  if(!gl.getProgramParameter(o.p,gl.LINK_STATUS)){for(const s of gl.getAttachedShaders(o.p))console.error(gl.getShaderInfoLog(s));throw new Error('link '+gl.getProgramInfoLog(o.p));}
  o.u={};let unit=0;gl.useProgram(o.p);
  const b=gl.getUniformBlockIndex(o.p,'Frame');if(b!==gl.INVALID_INDEX)gl.uniformBlockBinding(o.p,b,0);
  for(let i=0,n=gl.getProgramParameter(o.p,gl.ACTIVE_UNIFORMS);i<n;i++){const a=gl.getActiveUniform(o.p,i),l=gl.getUniformLocation(o.p,a.name);if(!l)continue;
    const k=a.name.replace('[0]',''),e={l,t:a.type};if(a.type===gl.SAMPLER_2D||a.type===gl.SAMPLER_2D_SHADOW||a.type===gl.SAMPLER_CUBE){e.unit=unit++;gl.uniform1i(l,e.unit);}o.u[k]=e;}
}
function use(o,vals){
  gl.useProgram(o.p);
  for(const [k,x] of [['tNz',NZ.t],['tFb',NZ.f]]){const e=o.u[k];if(e){gl.activeTexture(gl.TEXTURE0+e.unit);gl.bindTexture(gl.TEXTURE_2D,x.t);gl.bindSampler(e.unit,null);}}
  for(const k in vals){const e=o.u[k];if(!e)continue;const x=vals[k];
    if(e.unit!==undefined){gl.activeTexture(gl.TEXTURE0+e.unit);gl.bindTexture(e.t===gl.SAMPLER_CUBE?gl.TEXTURE_CUBE_MAP:gl.TEXTURE_2D,x.t||x);gl.bindSampler(e.unit,e.t===gl.SAMPLER_2D_SHADOW?cmpS:null);}
    else if(e.t===gl.FLOAT)gl.uniform1f(e.l,x);else if(e.t===gl.INT)gl.uniform1i(e.l,x);
    else if(e.t===gl.FLOAT_VEC2)gl.uniform2fv(e.l,x);else if(e.t===gl.FLOAT_VEC3)gl.uniform3fv(e.l,x);else if(e.t===gl.FLOAT_MAT3)gl.uniformMatrix3fv(e.l,false,x);else if(e.t===gl.FLOAT_MAT4)gl.uniformMatrix4fv(e.l,false,x);else gl.uniform4fv(e.l,x);}
}
const cmpS=gl.createSampler();
gl.samplerParameteri(cmpS,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);gl.samplerParameteri(cmpS,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
for(const f of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.samplerParameteri(cmpS,f,gl.LINEAR);
for(const f of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.samplerParameteri(cmpS,f,gl.CLAMP_TO_EDGE);
function tex(w,h,fmt,mips,near,rep){
  const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);const L=mips?Math.floor(Math.log2(Math.max(w,h)))+1:1;gl.texStorage2D(gl.TEXTURE_2D,L,fmt,w,h);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,near?gl.NEAREST:mips?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,near?gl.NEAREST:gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  if(rep){gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);}
  if(mips&&aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,8);
  return {t,w,h};
}
function fbo(cols,depth){
  const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);
  cols.forEach((c,i)=>gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,c.t,0));
  if(depth)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth.t,0);
  gl.drawBuffers(cols.length?cols.map((c,i)=>gl.COLOR_ATTACHMENT0+i):[gl.NONE]);
  const r=cols[0]||depth;return {f,w:r.w,h:r.h,c:cols};
}
function into(f){gl.bindFramebuffer(gl.FRAMEBUFFER,f?f.f:null);gl.viewport(0,0,f?f.w:cv.width,f?f.h:cv.height);}
const emptyVAO=gl.createVertexArray();
function quad(){gl.bindVertexArray(emptyVAO);gl.drawArrays(gl.TRIANGLES,0,3);}
function mips(t){gl.bindTexture(gl.TEXTURE_2D,t.t);gl.generateMipmap(gl.TEXTURE_2D);}
function vao(attrs,index){
  const v=gl.createVertexArray();gl.bindVertexArray(v);
  for(const [loc,size,data,div,stride,off] of attrs){let b=data;if(!(data instanceof WebGLBuffer)){b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);}
    gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,(stride||0)*4,(off||0)*4);if(div)gl.vertexAttribDivisor(loc,div);}
  if(index){const b=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,index,gl.STATIC_DRAW);}
  gl.bindVertexArray(null);return {v,n:index?index.length:0};
}
// ---------- maths ----------
const {sin,cos,exp,abs,min,max,sqrt,PI,floor,hypot,atan2,random}=Math;
const clamp=(x,a,b)=>min(max(x,a),b),mix=(a,b,t)=>a+(b-a)*t,ss=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const norm=a=>{const l=hypot(...a)||1;return a.map(x=>x/l);},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
function mul(a,b){const r=new Float32Array(16);for(let c=0;c<4;c++)for(let i=0;i<4;i++)r[c*4+i]=a[i]*b[c*4]+a[4+i]*b[c*4+1]+a[8+i]*b[c*4+2]+a[12+i]*b[c*4+3];return r;}
function view(e,t,up){const f=norm([e[0]-t[0],e[1]-t[1],e[2]-t[2]]),r=norm(cross(up,f)),u=cross(f,r);return [r[0],u[0],f[0],0,r[1],u[1],f[1],0,r[2],u[2],f[2],0,-dot(r,e),-dot(u,e),-dot(f,e),1];}
const persp=(tx,ty,n,f)=>[1/tx,0,0,0,0,1/ty,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0],ortho=(s,n,f)=>[1/s,0,0,0,0,1/s,0,0,0,0,2/(n-f),0,0,0,(f+n)/(n-f),1];

// ---------- frame constants ----------
const F=new Float32Array(16*4+4*14),ubo=gl.createBuffer();gl.bindBuffer(gl.UNIFORM_BUFFER,ubo);gl.bufferData(gl.UNIFORM_BUFFER,F.byteLength,gl.DYNAMIC_DRAW);gl.bindBufferBase(gl.UNIFORM_BUFFER,0,ubo);
const SLOT={cam:64,camR:68,camU:72,camF:76,lid:80,gaze:84,key:88,keyC:92,cur:96,curC:100,pup:104,misc:108,res:112};
const put=(k,a,b,c,d)=>{const i=SLOT[k];F[i]=a;F[i+1]=b;F[i+2]=c;F[i+3]=d;};
const pushFrame=()=>{gl.bindBuffer(gl.UNIFORM_BUFFER,ubo);gl.bufferSubData(gl.UNIFORM_BUFFER,0,F);};

// ---------- meshes ----------
const u32=a=>new Uint32Array(a);
function grid(nx,ny,z){const p=[],ix=[];for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++)p.push(i/nx,j/ny,z);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i;ix.push(a,a+1,a+nx+1,a+1,a+nx+2,a+nx+1);}return {p,ix};}
function skinMesh(gx){const p=[],ix=[];let base=0;
  for(const [s,ny] of [[0,floor(gx*.15)],[1,floor(gx*.17)],[2,floor(gx*.24)]]){const g=grid(gx,ny,s);for(const v of g.p)p.push(v);for(const i of g.ix)ix.push(i+base);base+=g.p.length/3;}
  return vao([[0,3,new Float32Array(p)]],u32(ix));}
// triangles smaller than a few pixels cost several times their share, so the mesh only gets finer when you zoom in
const mSkinHi=skinMesh(Q.gx),mSkinMid=skinMesh(Q.gm),mSkinLo=skinMesh(120);
const sheet=(a,b)=>{const g=grid(a,b,0);return vao([[0,3,new Float32Array(g.p)]],u32(g.ix));},mFloorHi=sheet(220,130),mFloorMid=sheet(80,46),mGlobe=sheet(56,44);
function hairMesh(list,seg){const g=[],ix=[];for(let i=0;i<=seg;i++){g.push(i/seg,-1,i/seg,1);if(i<seg){const a=i*2;ix.push(a,a+1,a+2,a+1,a+3,a+2);}}
  const d=new Float32Array(list.flat()),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);
  const m=vao([[0,2,new Float32Array(g)],[1,4,b,1,12,0],[2,4,b,1,12,4],[3,4,b,1,12,8]],u32(ix));m.count=list.length;return m;}
// the lid curves again, for placing things on the unwrapped skin
const LX=-1.47,RX=1.07,lidU=x=>clamp((x-LX)/(RX-LX),0,1),bell=(u,a,b)=>{const m=a/(a+b);return Math.pow(max(u,1e-5),a)*Math.pow(max(1-u,1e-5),b)/(Math.pow(m,a)*Math.pow(1-m,b));};
const cantY=x=>{const u=(x-LX)/(RX-LX);return -.125+.17*ss(-.25,1.25,u)-.10*ss(1,1.9,u);},fLoJ=u=>bell(u,1.10,.84),upB=x=>cantY(x)-fLoJ(lidU(x))*.37,loB=x=>cantY(x)-fLoJ(lidU(x))*.52,crJ=x=>cantY(x)+.02+bell(clamp((x+1.62)/3.2,0,1),.52,.50)*.68;
const lidNear=(x,y)=>y>upB(x)?ss(1.05,.55,y-upB(x)):ss(.62,.12,loB(x)-y);
function lashes(seed){
  const R=rng(seed),L=[],W=RX-LX,N=()=>(R()+R()+R()-1.5)/1.5;
  // lashes grow in untidy tufts: a tuft shares a lean, its members disagree a little, some spots stay bare
  const row=(side,n,u0,u1,len,rad,a0,a1,swp,bare)=>{let u=u0;const step=(u1-u0)/n;
    while(u<u1){const m=1+floor(R()*R()*6),lean=N()*.16,cu=u+m*step*.5,cx=LX+cu*W,pull=.25+.75*R(),curl=N()*.22,tuft=.80+.34*R();
      for(let i=0;i<m&&u<u1;i++){u+=step*(.45+1.1*R());const x=LX+u*W,l=len(u)*tuft*(.62+.52*Math.sqrt(R()));
        L.push([x,side,R()*R()*.030+(R()<.12?.02*R():0),l,a0+N()*.24,a1+curl+N()*.26,swp(x)+lean+N()*.10,clamp((cx-x)*.75*pull/l+N()*.03,-.3,.3),rad*(.78+.44*R()),R()*6.28,R(),N()*(R()<.10?.34:.09)]);}
      if(R()<bare)u+=step*(1+2.6*R());}};
  row(1,118,.085,.982,u=>.66*(.36+.66*ss(.02,.62,u)-.10*ss(.86,1,u)),.0041,-.42,1.30,x=>(x+.32)*.50,.20);
  row(1,46,.12,.97,u=>.40*(.34+.62*ss(.02,.6,u)),.0034,-.25,1.12,x=>(x+.30)*.46,.35);
  row(-1,74,.18,.955,u=>.30*(.42+.58*ss(.05,.6,u)),.0034,-.10,.98,x=>(x+.22)*.46,.42);
  row(-1,22,.24,.93,u=>.17*(.5+.5*ss(.05,.6,u)),.0026,.05,.8,x=>(x+.22)*.4,.5);
  return L;
}
// ---------- vessels: branching random walks turned into ribbons ----------
function ribbons(paths){const a=[];
  for(const p of paths){for(let i=0;i<p.length-1;i++){const A=p[i],B=p[i+1],P0=p[max(i-1,0)],P3=p[min(i+2,p.length-1)];
    let n0=[A.y-B.y+P0.y-A.y,B.x-A.x+A.x-P0.x],n1=[A.y-B.y+B.y-P3.y,B.x-A.x+P3.x-B.x];const l0=hypot(...n0)||1,l1=hypot(...n1)||1;n0=[n0[0]/l0*A.w,n0[1]/l0*A.w];n1=[n1[0]/l1*B.w,n1[1]/l1*B.w];
    const v=(P,n,s,k)=>a.push(P.x+n[0]*s,P.y+n[1]*s,s,k,P.e||0,0);
    v(A,n0,-1,A.k);v(A,n0,1,A.k);v(B,n1,-1,B.k);v(A,n0,1,A.k);v(B,n1,1,B.k);v(B,n1,-1,B.k);}}
  const d=new Float32Array(a),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);
  const m=vao([[0,4,b,0,6,0],[1,2,b,0,6,4]]);m.n=d.length/6;m.b=b;return m;}
function grow(R,out,x,y,a,w,k,o,depth=0){
  const p=[];let da=0,steps=o.steps*(.6+.8*R())*(o.short?.62**depth:1),f=R()*9;
  for(let i=0;i<steps;i++){p.push({x,y,e:.12+.85*(1-clamp((hypot(x,y)-.5)/1.1,0,1)),w:max(w,o.minw),k:k*min(1,w/o.minw)*min(1,(steps-i)/10)});
    da+=(R()-.5)*o.kink;da*=.80;const t=o.dir(x,y,a);a+=da+t+sin(i*.55+f)*o.wave;x+=cos(a)*o.ds;y+=sin(a)*o.ds;w*=o.taper;
    if(o.stop(x,y))break;
    if(depth<o.depth&&R()<o.branch)grow(R,out,x,y,a+(R()<.5?-1:1)*(.45+.5*R()),w*(.55+.3*R()),k,o,depth+1);}
  if(p.length>2)out.push(p);
}
const wrapA_=0,wrapA=d=>d-2*PI*Math.round(d/(2*PI));
function scleraVessels(seed){
  // a handful of trunks enter from the corners, fork, thin out and sink; most of the white stays clear
  const R=rng(seed),fine=[],deep=[],cap=[],inward=g=>(x,y,a)=>wrapA(atan2(-y,-x)-a)*g;
  const trunk=(out,side,spread,r0,w,k,len,o)=>{const t=(side>0?0:PI)+(R()-.5)*spread;grow(R,out,cos(t)*r0,sin(t)*r0,t+PI+(R()-.5)*.35,w,k,{ds:.0115,kink:.17,wave:.055,taper:.988,minw:.0016,branch:.040,depth:3,short:1,steps:len,dir:inward(.022),stop:(x,y)=>hypot(x,y)<.575,...o});};
  for(const [s,n] of [[1,5],[-1,6]])for(let i=0;i<n;i++)trunk(fine,s,1.15,1.42+.2*R(),.0062*(.5+.8*R()),.55+.45*R(),62+44*R(),{});
  for(let i=0;i<5;i++)trunk(fine,R()<.5?1:-1,3.2,1.40,.0036,.45,60,{});
  for(let i=0;i<9;i++)trunk(deep,R()<.5?1:-1,2.6,1.5,.014*(.5+R()),.55,70,{kink:.08,wave:.02,minw:.005,branch:.03,depth:2});
  for(let i=0;i<150;i++){const s=R()<.5?0:PI,t=s+(R()+R()-1)*1.0,r=.80+R()*.75;grow(R,cap,cos(t)*r,sin(t)*r,t+PI+(R()-.5)*2.2,.0016*(.6+R()),.35+.55*R()*ss(.7,1.2,r),{steps:26,ds:.0095,kink:.24,wave:.10,taper:.985,minw:.0013,branch:.05,depth:1,short:1,dir:inward(.02),stop:(x,y)=>hypot(x,y)<.56});}
  for(let i=0;i<110;i++){const t=R()*2*PI,r=.585+.045*R();grow(R,cap,cos(t)*r,sin(t)*r,t+PI+(R()-.5)*1.3,.0014,.4*R(),{steps:9,ds:.008,kink:.4,wave:.15,taper:.96,minw:.0011,branch:.08,depth:1,dir:inward(.1),stop:(x,y)=>hypot(x,y)<.515});}
  return [[fine,[1,0,0,0]],[deep,[0,1,0,0]],[cap,[0,0,1,0]]];
}
function skinVessels(seed){
  const R=rng(seed),a=[],b=[];const o={steps:60,ds:.014,kink:.40,wave:.12,taper:.985,minw:.0016,branch:.07,depth:2,dir:()=>0,stop:()=>false};
  for(let i=0;i<34;i++){const x=-1.35+2.5*R(),u=(x+1.47)/2.64,up=R()<.55,y=up?-.42*4*u*(1-u)*.8+.02+.75*R():-.62*4*u*(1-u)*.85-.12-.45*R();grow(R,a,x,y,R()*6.28,.0026*(.6+R()),.55,o);}
  for(let i=0;i<16;i++){const x=-1.3+2.4*R(),y=(R()<.6?.05+.6*R():-.75-.4*R());grow(R,b,x,y,(R()<.5?0:PI)+(R()-.5)*1.6,.016*(.6+R()),.6,{...o,steps:70,ds:.02,kink:.16,wave:.03,minw:.006});}
  return [[a,[1,0,0,0]],[b,[0,1,0,0]]];
}
function fundusVessels(seed){
  const R=rng(seed),art=[],ven=[];const dx=-.36,dy=.02;
  for(const [out,w0,off] of [[art,.0085,.0],[ven,.0125,.13]])
    for(const [a0,q] of [[1.15,1],[-1.15,1],[2.25,.8],[-2.25,.8],[.40,.28],[-.36,.28],[2.95,.3]]){
      const a=a0+off*(a0>0?1:-1)+(R()-.5)*.14;
      // temporal vessels arc around the macula; everything else fans outward
      const dir=(x,y,h)=>{const mx=x-.16,my=y+.01,r=hypot(mx,my);if(x<dx+.06&&abs(a0)>2)return wrapA(atan2(y-dy,x-dx)-h)*.035;
        const side=y>dy?1:-1,tan=atan2(my,mx)-side*PI/2,out=atan2(my,mx),k=clamp((.44-r)/.30,-1,1);return wrapA(tan+side*k*.75-h)*(r<.24?.20:.055)+(r<.2?wrapA(out-h)*.05:0);};
      grow(R,out,dx+cos(a)*.015,dy+sin(a)*.015,a,w0*q,.92,{steps:125,ds:.012,kink:.085,wave:.030,taper:.984,minw:.0014,branch:.050,depth:2,short:1,dir,stop:(x,y)=>hypot(x,y)>1||hypot(x-.16,y+.01)<.10});}
  return [[art,[1,0,0,0]],[ven,[0,1,0,0]]];
}

// ---------- the implant's owner ----------
const MODES=['NORMAL','THERMAL','TARGET','CORRUPT'],EM=[[.10,.80,1.],[1.,.30,.12],[.14,.72,.82],[.62,.30,.62]];
const IT={};let mLash,mFuzz,mPart,hudC,hudX,hudT=0,hudK='';
const em=[.10,.80,1.],ring={a:0,b:.4,va:0,vb:0,ta:0,tb:.4,foc:.5,tf:.5,lock:1,moved:0};
const sig={flick:1,next:9,seq:null};const rain={d:[],t:0,buf:null,vao:null,n:0,arr:new Float32Array(8*900)};
const THEME={presets:4,seed:23.4,frame:.93,dof:11,key:[-.64,.27,.72],minPupil:.140,mode:0,prev:0,sweep:1,step:0,
  keyI:()=>1.42,keyC:()=>[.97,.095,.90],curI:()=>70*sig.flick,curC:()=>[.07,.74,1.],
  light:()=>[4.35,1.6,4.35],curP:()=>persp(.40,.40,2.5,9.5),
  click(){THEME.setMode((THEME.mode+1)%4);},
  setMode(m){m=((m%4)+4)%4;if(m===THEME.mode&&THEME.sweep>=1)return;THEME.prev=THEME.mode;THEME.mode=m;THEME.sweep=0;S.startle=.35;AU.change();},
  onOpen(){if(random()<.38&&THEME.sweep>=1){THEME.prev=9;THEME.sweep=0;}}, // the display redraws from the centre out
  tick(s,dt){
    THEME.sweep=min(1,THEME.sweep+dt/(calm?.35:.85));if(THEME.sweep>=1)THEME.prev=THEME.mode;THEME.step=s.t*(calm?.35:1.5);
    for(const i of [0,1,2])em[i]=kd(em[i],EM[THEME.mode][i]*(THEME.mode===3?.85+.15*sin(s.t*5):1),dt,.35);
    // rings swing while the eye travels, then turn to a notch and lock once it settles
    if(s.sac||s.speed>.25){ring.moved=s.t;ring.lock=0;}else if(!ring.lock&&s.t-ring.moved>.28){ring.lock=1;ring.ta=ring.a+(random()<.5?-1:1)*(2*PI/9)*(1+floor(random()*2));ring.tb=ring.b+(random()<.5?-1:1)*(2*PI/14)*(1+floor(random()*3));ring.tf=.15+.8*random();AU.move(.2);}
    if(!ring.lock){ring.ta+=dt*.9;ring.tb-=dt*1.2;}
    for(const [p,v,t] of [['a','va','ta'],['b','vb','tb']]){ring[v]+=((ring[t]-ring[p])*(ring.lock?130:30)-ring[v]*(ring.lock?15:9))*dt;ring[p]+=ring[v]*dt;}
    ring.foc+=((ring.tf-ring.foc)*9)*dt+(ring.lock?0:sin(s.t*9)*dt*.10);
    // the failing tube: at most two soft dips, well under three a second
    if(!calm){if(!sig.seq&&s.t>sig.next)sig.seq={t:0,n:1+floor(random()*2),d:.25+.6*random()};if(sig.seq){const q=sig.seq;q.t+=dt;const k=q.t/.55,i=floor(k);if(i>=q.n){sig.seq=null;sig.next=s.t+5+random()*11;sig.flick=1;}else{const f=k-i;sig.flick=1-q.d*ss(0,.12,f)*ss(.62,.30,f);}}}
    THEME.rain(s,dt);
  },
  rain(s,dt){ // beads land, swell, merge, let go and run
    const R=rain,D=R.d;R.t+=dt*(calm?9:26);
    while(R.t>1){R.t-=RY>2?.6:1;if(D.length<(RY>2?900:820)){const x=-2.15+4.3*random(),y=-RY+2*RY*random(),r=.0070+.042*random()**5;THEME.bead(x,y,r);}}
    for(const d of D){if(d.r>.046*d.g&&!d.run)d.run=1;if(!d.run)continue;
      d.v=kd(d.v,(d.r*9)*(.25+.75*max(0,sin(s.t*d.w+d.p)))*(d.x>.9?1.3:1),dt,.12);const st=d.v*dt;d.y-=st;d.x+=sin(d.y*23+d.p)*st*.22;d.s=kd(d.s,min(.9,d.v*3.),dt,.2);d.r-=st*.0042;d.tr+=st;
      if(d.tr>.055+.05*random()){d.tr=0;if(D.length<880)THEME.bead(d.x+(random()-.5)*.006,d.y+d.r*1.5,.0045+.0035*random());}
      for(const o of D)if(o!==d&&!o.dead){const dx=o.x-d.x,dy=o.y-d.y,q=d.r+o.r*.8;if(dx*dx+dy*dy<q*q){d.r=Math.cbrt(d.r**3+o.r**3);o.dead=1;}}
      const up=upB(d.x)+.075;if(abs(d.x+.2)<1.22&&d.y<up&&d.y>loB(d.x)-.06)d.dead=1;if(d.y<-RY-.05||d.r<.006)d.dead=1;}
    R.d=D.filter(d=>!d.dead);
  },
  bead(x,y,r){if(abs(x+.2)<1.25&&y<upB(x)+.10&&y>loB(x)-.09)return;for(const o of rain.d){const dx=o.x-x,dy=o.y-y,q=o.r+r;if(dx*dx+dy*dy<q*q*.8){o.r=Math.cbrt(o.r**3+r**3);return;}}
    rain.d.push({x,y,r,v:0,s:0,run:0,tr:0,g:.8+.9*random(),w:1.5+3*random(),p:random()*6.3,dead:0});},
  programs:()=>({street:prog(VS_QUAD,FS_STREET),bg:prog(VS_QUAD,FS_BG),bg2:prog(VS_QUAD,FS_BG2),rain:prog(VS_RAIN,FS_RAIN),drop:prog(VS_DROP,FS_DROP),fade:prog(VS_QUAD,FS_FADE),glow:prog(VS_QUAD,FS_GLOW),halo:prog(VS_QUAD,FS_HALO),part:prog(VS_PART,LIGHT+FS_PART),sPart:prog(VS_PART,'void main(){}'),impH:prog(VS_QUAD,FS_IMPH),hgrad:prog(VS_QUAD,FS_HGRAD),
    irisBg:prog(VS_QUAD,FS_IRISBG),iris:prog(VS_IRIS,FS_IRIS),irisN:prog(VS_QUAD,FS_IRISN),vein:prog(VS_VEIN,FS_VEIN.replace('o=uM*k*w;','o=vec4((uM*k*w).rg,e*step(.05,k*w)*step(.5,uM.r),1.);')),fur:prog(VS_FUR,FS_FUR),pit:prog(VS_PIT,FS_PIT),skinH:prog(VS_QUAD,FS_SKINH),skinN:prog(VS_QUAD,FS_SKINN),cell:prog(VS_QUAD,FS_CELL),fuzz:prog(VS_FUZZ,LIGHT+FS_FUZZ)}),
  uni:()=>({tCube:T.cube,uEm:em,tI:T.imp,tIm:T.impM,tR:T.rain,tW:T.trail,tHud:T.hud,uMode:[THEME.mode,THEME.prev,THEME.sweep,THEME.step],uRing:[ring.a,ring.b,ring.foc,ring.lock]}),
  // live numbers only: where it looks, how close, how far the focus is, which mode
  hud(){if(S.t<hudT)return;hudT=S.t+.12;const key=[S.yaw*57,S.pit*57,S.zoom*60,S.focus*60,THEME.mode].map(q=>q.toFixed(1)).join();if(key===hudK)return;hudK=key;const x=hudX,n=1024,g=v=>(v>=0?'+':'\u2212')+abs(v).toFixed(1).padStart(4,'0'),dg=180/PI;x.clearRect(0,0,n,n);x.save();x.translate(n/2,n/2);x.strokeStyle=x.fillStyle='#fff';x.lineCap='butt';
    const arc=(r,a,b,w,al)=>{x.globalAlpha=al;x.lineWidth=w;x.beginPath();x.arc(0,0,r,a,b);x.stroke();};
    const ya=S.yaw,pa=S.pit;arc(452,-.62,.62,1.6,.55);arc(452,PI-.62,PI+.62,1.6,.55);for(let i=-6;i<=6;i++){const a=i*.1;for(const o of [0,PI]){x.globalAlpha=.6;x.lineWidth=1.6;x.beginPath();x.moveTo(cos(a+o)*452,sin(a+o)*452);x.lineTo(cos(a+o)*(i%3?442:432),sin(a+o)*(i%3?442:432));x.stroke();}}
    x.globalAlpha=1;for(const [a,o] of [[-pa*1.4,0],[ya*.9,PI]]){x.beginPath();x.moveTo(cos(a+o)*430,sin(a+o)*430);x.lineTo(cos(a+o+.022)*412,sin(a+o+.022)*412);x.lineTo(cos(a+o-.022)*412,sin(a+o-.022)*412);x.closePath();x.fill();}
    const zf=exp(S.zoom*LZ);arc(404,PI/2-.5,PI/2-.5+min(1,S.zoom)*1.0,5,.8);arc(404,PI/2-.5,PI/2+.5,1.2,.45);
    x.font='500 27px ui-monospace,Menlo,Consolas,monospace';x.globalAlpha=.95;const mm=(1.1-S.focus)*12+92;
    x.textAlign='left';x.fillText('GAZE '+g(ya*dg)+'\u00b0 '+g(pa*dg)+'\u00b0',-395,-262);x.textAlign='right';x.fillText('ZOOM '+zf.toFixed(1)+'\u00d7',392,-262);x.textAlign='left';x.fillText('FOCUS '+mm.toFixed(1)+' mm',-395,286);x.textAlign='right';x.fillText('MODE '+MODES[THEME.mode],392,286);x.restore();
    gl.bindTexture(gl.TEXTURE_2D,T.hud.t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,hudC);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);},
  pre(){THEME.hud();const R=rain,D=R.d,a=R.arr;let n=0;for(const d of D){if(n>=900)break;a.set([d.x,d.y,d.r,0,d.s,d.p,d.w,0],n*8);n++;}
    gl.bindBuffer(gl.ARRAY_BUFFER,R.buf);gl.bufferSubData(gl.ARRAY_BUFFER,0,a.subarray(0,n*8));gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);into(T.rainF);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);use(P.drop,{});gl.bindVertexArray(R.vao.v);gl.drawArraysInstanced(gl.TRIANGLES,0,6,n);
    into(T.trailF);gl.enable(gl.BLEND);gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);use(P.fade,{uK:.006});quad();gl.blendFunc(gl.ONE,gl.ONE);use(P.drop,{});gl.bindVertexArray(R.vao.v);gl.drawArraysInstanced(gl.TRIANGLES,0,6,n);gl.disable(gl.BLEND);},
  cast(i){arr(mPart,P.sPart,{uPass:i});},
  bakes(){
    const n=Q.skin,drop=(...x)=>x.forEach(t=>gl.deleteTexture(t.t)),blendMax=on=>{if(on){gl.enable(gl.BLEND);gl.blendEquation(gl.MAX);gl.blendFunc(gl.ONE,gl.ONE);}else{gl.blendEquation(gl.FUNC_ADD);gl.disable(gl.BLEND);}};
    const veins=(sets,size,s)=>{const t=tex(size,size,gl.RGBA8,1),f=fbo([t]);into(f);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);blendMax(1);for(const [p,m] of sets){const r=ribbons(p);use(P.vein,{uM:m,uS:s});gl.bindVertexArray(r.v);gl.drawArrays(gl.TRIANGLES,0,r.n);gl.deleteBuffer(r.b);}blendMax(0);mips(t);return t;};
    const strokes=(t,sets)=>{into(fbo([t]));gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);blendMax(1);gl.bindVertexArray(emptyVAO);for(const [c,off,jit,w,d,l,reg] of sets){use(P.fur,{uF:[c,off,jit,THEME.seed+off*3+w*900],uW:[w,d,l,reg]});gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,42,c);}blendMax(0);mips(t);};
    let vs,tF,tC,tP,tH;const R=rng(77),LL=lashes(33),pores=[],pit=[];
    for(let i=0;i<9000;i++){const x=(R()-.5)*4.4,y=(R()-.5)*4.4,L=lidNear(x,y);if(R()>mix(.62,.10,L)||y>upB(x)-.05&&y<upB(x)+.07||y<loB(x)+.05&&y>loB(x)-.07&&abs(x+.2)<1.3)continue;const z=mix(.0030+.0058*R()*R(),.0017+.0018*R(),L);pit.push([x,y,z,0,z*mix(.55,.35,L),z*.10,0,R()*6.28]);pores.push([x,y,L]);}
    for(const l of LL){const e=.026+l[2],s=l[1];pit.push([l[0],s>0?upB(l[0])+e:loB(l[0])-e,l[8]*2.9,0,l[8]*.9,l[8]*.85,1,R()*6.28]);l[4]+=0;l[7]=clamp(l[7]*1.7,-.42,.42);l[6]+=(R()-.5)*.10;} // rain drags them into points
    return [
      ()=>{const s=Q.cube,t=gl.createTexture(),f=gl.createFramebuffer();gl.bindTexture(gl.TEXTURE_CUBE_MAP,t);gl.texStorage2D(gl.TEXTURE_CUBE_MAP,Math.log2(s)+1,gl.RGBA16F,s,s);gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        const F3=[[0,0,-1,0,-1,0,1,0,0],[0,0,1,0,-1,0,-1,0,0],[1,0,0,0,0,1,0,1,0],[1,0,0,0,0,-1,0,-1,0],[1,0,0,0,-1,0,0,0,1],[-1,0,0,0,-1,0,0,0,-1]];
        gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.viewport(0,0,s,s);F3.forEach((m,i)=>{gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,t,0);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);for(let k=0;k<6;k++){use(P.street,{uFace:new Float32Array(m),uI:k});quad();gl.flush();}gl.disable(gl.BLEND);});gl.bindTexture(gl.TEXTURE_CUBE_MAP,t);gl.generateMipmap(gl.TEXTURE_CUBE_MAP);T.cube={t};
        T.mir=tex(Q.mir,Q.mir,gl.RGBA16F,1);T.mirF=fbo([T.mir],tex(Q.mir,Q.mir,gl.DEPTH_COMPONENT24,0,1));},
      ()=>{const N=tex(n,n,gl.RGBA16F,1),m=tex(n>>1,n>>1,gl.RGBA8,1);const h=tex(n,n,gl.RG32F,0,1),f=gl.createFramebuffer();into(fbo([h]));use(P.impH,{});gl.drawBuffers([gl.COLOR_ATTACHMENT0]);quadT(n,n,6);
        gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,m.t,0);gl.drawBuffers([gl.NONE,gl.COLOR_ATTACHMENT1]);gl.viewport(0,0,m.w,m.h);quadT(m.w,m.h);into(fbo([N]));use(P.hgrad,{tS:h,uK:n/8.8});quad();drop(h);mips(N);mips(m);T.imp=N;T.impM=m;T.sskin={tI:N};},
      ()=>{T.eye={tVe:veins(scleraVessels(17).slice(0,2),Q.vein,1/1.75)};},
      ()=>{vs=veins(skinVessels(5),n>>1,2/4.4);tF=tex(n,n,gl.R16F,1);const k=.0036;strokes(tF,[[14000,0,.40,.0034,k*.95,.19,0],[13000,1.02,.40,.0032,k*.85,.16,0],[13000,-1.02,.40,.0032,k*.85,.16,0],[11000,1.57,.6,.0028,k*.55,.09,0],[24000,0,.6,.0017,k*.34,.11,0],[20000,.80,.6,.0016,k*.30,.10,0],[20000,-.80,.6,.0016,k*.30,.10,0],[26000,0,.45,.0022,k*.62,.16,1],[20000,1.57,.7,.0018,k*.44,.075,1]]);},
      ()=>{tC=tex(n>>1,n>>1,gl.R16F,1);strokes(tC,[[420,0,.22,.0080,.0044,.50,1],[90,0,.35,.0130,.0036,.60,0],[520,0,.50,.0052,.0032,.26,0],[200,1.35,.5,.0060,.0022,.22,0],[46,0,.16,.0095,.0062,.62,2]]);
        tP=tex(n,n,gl.RGBA16F,1);const d=new Float32Array(pit.flat()),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);const v=vao([[0,4,b,1,8,0],[1,4,b,1,8,4]]);into(fbo([tP]));gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);use(P.pit,{});gl.bindVertexArray(v.v);gl.drawArraysInstanced(gl.TRIANGLES,0,6,pit.length);gl.disable(gl.BLEND);mips(tP);},
      ()=>{tH=tex(n,n,gl.R16F,1);into(fbo([tH]));use(P.skinH,{tF,tC,tP});quadT(n,n);mips(tH);drop(tF,tC);const N=tex(n,n,gl.RGBA16F,1),a=tex(n>>1,n>>1,gl.RGBA8,1);into(fbo([N]));use(P.skinN,{tH,tV:vs,tP});gl.drawBuffers([gl.COLOR_ATTACHMENT0]);quadT(n,n);
        const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,a.t,0);gl.drawBuffers([gl.NONE,gl.COLOR_ATTACHMENT1]);gl.viewport(0,0,a.w,a.h);quadT(a.w,a.h);mips(N);mips(a);T.skin={tN:N,tA:a};drop(tH,vs,tP);const c=tex(Q.tile,Q.tile,gl.RGBA16F,1,0,1);into(fbo([c]));use(P.cell,{uTile:Q.tile});quadT(Q.tile,Q.tile);mips(c);T.skin.tD=c;},
      ()=>{const rw=Q.rain,b=gl.createBuffer();T.rain=tex(rw,rw>>1,gl.RGBA16F);T.rainF=fbo([T.rain]);T.trail=tex(rw>>1,rw>>2,gl.RGBA8);T.trailF=fbo([T.trail]);into(T.trailF);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);rain.buf=b;gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,rain.arr.byteLength,gl.DYNAMIC_DRAW);rain.vao=vao([[0,4,b,1,8,0],[1,4,b,1,8,4]]);
        for(let i=0;i<(RY>2?800:620);i++)THEME.bead(-2.15+4.3*R(),-RY+2*RY*R(),.006+.052*R()**4.5);T.hud=tex(1024,1024,gl.RGBA8);hudC=document.createElement('canvas');hudC.width=hudC.height=1024;hudX=hudC.getContext('2d',{willReadFrequently:true});},
      ()=>{const f=[];for(const [x,y,L] of pores){if(R()>.42||x>1.05||x<-2.15)continue;let s,b;if(y>crJ(x)+.02){s=1;const t=(y-crJ(x))/(2.7-crJ(x));b=(-.25+sqrt(.0625+3*t))/1.5;}else if(y>upB(x)){if(abs(x+.2)>1.1)continue;s=0;b=y-upB(x);}else{s=2;const e=loB(x)-y;if(e<.10)continue;const t=(e-.056)/(2.7+loB(x)-.056);b=.22+.78*(-.3+sqrt(.09+2.8*t))/1.4;}
          const dn=s===2?-1:1,a=(x>-.15?0:PI)+(x>-.15?1:-1)*dn*(.35+.7*R())*(s===1?.6:1);f.push([x,b,s,(.035+.075*R()*R())*mix(1,.6,L),a+(R()-.5)*.5,.30+.4*R(),R()*6.28,R(),0,0,0,0]);}mFuzz=hairMesh(f,6);mLash=hairMesh(LL,26);THEME.parts();}];
  },
  parts(){ // port, plug and lead
    const op=[],V=(x,y,z)=>new THREE.Vector3(x,y,z),X0=1.08,RR=.80,sz=(x,y)=>{const r=hypot(x,y);return (r<.86?sqrt(1.288-r*r):.7406-.418*(1-exp(-(r-.86)*2.778)))-.55*ss(.85,2.9,x)+.62*ss(.66,1.75,y)*(1-.35*ss(.6,2.2,x));};
    const frame=(x,y,h)=>{const a=(x-X0)/RR,z=sz(x,y)+h,m=new THREE.Matrix4().makeRotationY(a);m.setPosition(X0+RR*sin(a)+h*0,y,z-RR*(1-cos(a)));return m;};
    const put_=(g,m,id)=>{g.applyMatrix4(m);const q=g.index?g.toNonIndexed():g,p=q.attributes.position,n=q.attributes.normal,u=q.attributes.uv;for(let i=0;i<p.count;i++)op.push(p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i),u.getX(i),u.getY(i),id,0);};
    const F=frame(1.545,.045,0),at=(x,y,z,rx=0,ry=0,rz=0)=>F.clone().multiply(new THREE.Matrix4().makeRotationZ(.10)).multiply(new THREE.Matrix4().compose(V(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz)),V(1,1,1)));
    const rr=(w,h,r)=>{const s=new THREE.Shape();s.moveTo(-w+r,-h);s.lineTo(w-r,-h);s.quadraticCurveTo(w,-h,w,-h+r);s.lineTo(w,h-r);s.quadraticCurveTo(w,h,w-r,h);s.lineTo(-w+r,h);s.quadraticCurveTo(-w,h,-w,h-r);s.lineTo(-w,-h+r);s.quadraticCurveTo(-w,-h,-w+r,-h);return s;};
    const sh=rr(.112,.069,.024);sh.holes.push(rr(.092,.049,.014));put_(new THREE.ExtrudeGeometry(sh,{depth:.052,bevelEnabled:true,bevelThickness:.005,bevelSize:.005,bevelSegments:3,curveSegments:10}),at(0,0,.018),0);put_(new THREE.BoxGeometry(.19,.10,.01),at(0,0,.012),1);
    put_(new THREE.BoxGeometry(.150,.022,.030),at(0,.004,.034),1);for(let i=0;i<9;i++)for(const s of [-1,1])put_(new THREE.BoxGeometry(.0075,.004,.026),at(-.060+i*.015,.004+s*.0125,.036),2);
    for(const s of [-1,1]){put_(new THREE.CylinderGeometry(.0085,.0085,.012,20),at(s*.080,.004,.026,PI/2),0);}
    // a lead clipped along the lower plate, off to a pack under the collar
    const pts=[[1.40,-.40,.075],[1.47,-.50,.095],[1.50,-.66,.10],[1.44,-.86,.095],[1.38,-1.10,.11],[1.36,-1.4,.13]].map(([x,y,h])=>V(0,0,0).applyMatrix4(frame(x,y,h))),c=new THREE.CatmullRomCurve3(pts);put_(new THREE.TubeGeometry(c,160,.017,14,false),new THREE.Matrix4(),3);
    const J=frame(1.385,-.375,.070);put_(new THREE.CylinderGeometry(.026,.030,.075,28),J.clone().multiply(new THREE.Matrix4().makeRotationZ(.60)),0);put_(new THREE.CylinderGeometry(.0305,.0305,.010,28),J.clone().multiply(new THREE.Matrix4().makeRotationZ(.60)).multiply(new THREE.Matrix4().makeTranslation(0,-.030,0)),4);
    for(const [x,y] of [[1.495,-.62],[1.405,-.99]]){const g=new THREE.TorusGeometry(.024,.006,10,28,PI);put_(g,frame(x,y,.078).multiply(new THREE.Matrix4().makeRotationX(0)),0);}
    const d=new Float32Array(op),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);mPart=vao([[0,3,b,0,10,0],[1,3,b,0,10,3],[2,4,b,0,10,6]]);mPart.n=d.length/10;
  },
  iris(i,seed){if(IT.h)return;const R=rng(floor(seed*977)),n=Q.iris;IT.c=tex(n,n,gl.RGBA8,0);IT.h=tex(n,n,gl.R16F,1);IT.fc=fbo([IT.c]);IT.fh=fbo([IT.h]);IT.n=tex(n,n,gl.RGBA16F,1);IT.a=tex(n,n,gl.RGBA8,1);IT.g=fbo([IT.n,IT.a]);
    const cr=new Float32Array(120);for(let k=0;k<30;k++){const near=k<14;cr.set([R()*6.283,near?.30+.2*R():.55+.27*R(),near?.012+.06*R()*R():.006+.03*R(),.06+.12*R()],k*4);}
    const U={uCr:cr,uSeed:seed%50,uFib:[.56,.56,.56],uDeep:[.035,.035,.035],uCol:[.62,.62,.62],uPig:[.05,.05,.05],uMix:[.3,.2,n,1.1]};gl.disable(gl.DEPTH_TEST);
    for(const h of [0,1]){into(h?IT.fh:IT.fc);gl.disable(gl.BLEND);use(P.irisBg,{...U,uKind:[h,1]});quad();gl.enable(gl.BLEND);gl.blendEquation(h?gl.MAX:gl.FUNC_ADD);gl.blendFunc(gl.ONE,h?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);gl.bindVertexArray(emptyVAO);
      const L=(cnt,r0,r1,w,h0,h1,wan,b,j,op)=>{use(P.iris,{...U,uKind:[h,op],uA:[cnt,r0,r1,w],uB:[h0,h1,wan,b],uC:[j,0]});gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,88,cnt);};
      L(600,.05,1.04,.0110,.10,.30,.055,-.10,.20,.5);L(900,.10,1.02,.0065,.30,.60,.040,.0,.60,.6);L(700,.15,.98,.0060,.50,.86,.042,.12,.50,.7);L(800,-.01,.34,.0050,.40,.72,.016,.05,.12,.6);gl.blendEquation(gl.FUNC_ADD);gl.disable(gl.BLEND);}
    mips(IT.h);into(IT.g);use(P.irisN,{...U,uSpot:new Float32Array(32),tH:IT.h,tC:IT.c});quad();mips(IT.n);mips(IT.a);T.eye.tIC=IT.a;T.eye.tIN=IT.n;},
  holdF:110,holdV:0,holdTone(c,o,g,out){o.connect(g).connect(out);},
  // rain on metal and glass, a transformer, distant traffic
  drone(c,out,noise){const N=(type,f,q,v)=>{const s=c.createBufferSource(),b=c.createBiquadFilter(),g=c.createGain();s.buffer=noise;s.loop=true;b.type=type;b.frequency.value=f;b.Q.value=q;g.gain.value=v;s.connect(b).connect(g).connect(out);s.start(0,random());return g;};N('highpass',2600,.4,.020);N('bandpass',900,.5,.022);const t=N('lowpass',130,.8,.10),l=c.createOscillator(),lg=c.createGain();l.frequency.value=.05;lg.gain.value=.05;l.connect(lg).connect(t.gain);l.start();
    for(const [f,v] of [[60,.018],[120,.010],[180,.005]]){const o=c.createOscillator(),g=c.createGain();o.frequency.value=f;g.gain.value=v;o.connect(g).connect(out);o.start();}},
  sBlink(t,h){h(1400,1.2,.05,.022,.006,600);},sMove(t,h,e){t(900+500*e,1300,.028,.006,'triangle',.002);},sPoke(){},sChange(t,h){t(420,860,.16,.030,'triangle',.008);h(3200,2,.20,.025,.02,900);}
};
const arr=(m,o,v)=>{use(o,v);gl.bindVertexArray(m.v);gl.drawArrays(gl.TRIANGLES,0,m.n);};

// ---------- sound: starts on the first click, M mutes ----------
const AU=(()=>{let c,out,on=true,hum,humG,noise;
  const env=(g,t,a,d,v)=>{g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+d);};
  const tone=(f0,f1,d,v,type='sine',a=.004)=>{if(!c||!on)return;const t=c.currentTime,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(max(f1,1),t+d);env(g,t,a,d,v);o.connect(g).connect(out);o.start(t);o.stop(t+a+d+.05);};
  const hiss=(f,q,d,v,a=.01,f1=f)=>{if(!c||!on)return;const t=c.currentTime,s=c.createBufferSource(),b=c.createBiquadFilter(),g=c.createGain();s.buffer=noise;s.loop=true;b.type='bandpass';b.frequency.setValueAtTime(f,t);b.frequency.exponentialRampToValueAtTime(f1,t+a+d);b.Q.value=q;env(g,t,a,d,v);s.connect(b).connect(g).connect(out);s.start(t,random());s.stop(t+a+d+.05);};
  return {start(){if(c)return;try{c=new (self.AudioContext||self.webkitAudioContext)();}catch{return;}
      out=c.createGain();out.gain.value=0;const comp=c.createDynamicsCompressor();out.connect(comp).connect(c.destination);out.gain.linearRampToValueAtTime(.8,c.currentTime+3);
      noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate);const d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=random()*2-1;
      THEME.drone(c,out,noise);hum=c.createOscillator();humG=c.createGain();humG.gain.value=0;THEME.holdTone(c,hum,humG,out);hum.start();
      setInterval(()=>{if(humG)humG.gain.setTargetAtTime(S.hold*THEME.holdV,c.currentTime,.08);hum.frequency.setTargetAtTime(THEME.holdF*(1+.5*S.hold+.6*S.zoom),c.currentTime,.1);},60);c.resume?.();},
    mute(){on=!on;if(out)out.gain.setTargetAtTime(on?.8:0,c.currentTime,.1);},
    beat(){const v=.16+.5*S.irr+.22*S.hold;tone(62,38,.13,v);setTimeout(()=>tone(54,34,.12,v*.6),150);},
    blink(){THEME.sBlink(tone,hiss);},move(e){THEME.sMove(tone,hiss,e);},poke(){THEME.sPoke(tone,hiss);},change(){THEME.sChange(tone,hiss);}};
})();

// ---------- programs ----------
const P={
  skin:prog(VS_SKIN,LIGHT+FS_SKIN),floor:prog(VS_FLOOR,'#define FLOOR\n'+LIGHT+FS_GLOBE),lash:prog(VS_LASH,LIGHT+FS_LASH),globe:prog(VS_GLOBE,LIGHT+FS_GLOBE),
  mSkin:prog(VS_MSKIN,FS_MSKIN),mLash:prog(VS_LASH,FS_MLASH),sssd:prog(VS_QUAD,FS_SSSD),sss:prog(VS_QUAD,FS_SSS),
  sSkin:prog(VS_SKIN,'void main(){}'),sLash:prog(VS_LASH,'void main(){}'),
  coc:prog(VS_QUAD,FS_COC),dof:prog(VS_QUAD,FS_DOF),fill:prog(VS_QUAD,FS_FILL),film:prog(VS_QUAD,FS_FILM),
  ...THEME.programs()
};
// ---------- render targets ----------
const shK=tex(Q.shadow,Q.shadow,gl.DEPTH_COMPONENT24,0,1),shC=tex(Q.shadow,Q.shadow,gl.DEPTH_COMPONENT24,0,1),fK=fbo([],shK),fC=fbo([],shC);
const T={};let RT=null,scale=1;
function targets(){
  const w=max(2,Math.round(cv.width*scale)),h=max(2,Math.round(cv.height*scale));if(RT&&RT.w===w&&RT.h===h)return;
  if(RT)for(const k of RT.kill)k();
  const kill=[],tx=(...a)=>{const t=tex(...a);kill.push(()=>gl.deleteTexture(t.t));return t;},fb=c=>{const f=fbo(c);kill.push(()=>gl.deleteFramebuffer(f.f));return f;};
  const ms=gl.createFramebuffer(),rc=gl.createRenderbuffer(),rd=gl.createRenderbuffer();kill.push(()=>{gl.deleteFramebuffer(ms);gl.deleteRenderbuffer(rc);gl.deleteRenderbuffer(rd);});
  const n=min(Q.msaa||4,(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)||[0])[0]||0);
  gl.bindRenderbuffer(gl.RENDERBUFFER,rc);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,n,gl.RGBA16F,w,h);
  gl.bindRenderbuffer(gl.RENDERBUFFER,rd);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,n,gl.DEPTH_COMPONENT24,w,h);
  gl.bindFramebuffer(gl.FRAMEBUFFER,ms);const r2=gl.createRenderbuffer();kill.push(()=>gl.deleteRenderbuffer(r2));gl.bindRenderbuffer(gl.RENDERBUFFER,r2);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,n,gl.RGBA16F,w,h);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,rc);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.RENDERBUFFER,r2);gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rd);
  const hw=max(1,w>>1),hh=max(1,h>>1),R=gl.RGBA16F;
  RT={w,h,kill,ms:{f:ms,w,h},s:fb([tx(w,h,R)]),df:fb([tx(w,h,R)]),m:fb([tx(w,h,R)]),c:fb([tx(hw,hh,R)]),d:fb([tx(hw,hh,R)]),e:fb([tx(hw,hh,R)]),b:[],u:[]};
  // scattering pyramid, one texture with hand-filtered levels
  RT.gt=tx(hw,hh,R,1);RT.g=fb([RT.gt]);RT.bg=fb([tx(max(1,w>>2),max(1,h>>2),R)]);RT.h2=fb([tx(max(1,hw>>1),max(1,hh>>1),R)]);RT.dc=tx(hw,hh,R,1);gl.bindTexture(gl.TEXTURE_2D,RT.dc.t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);RT.df_=[];RT.nl=min(8,floor(Math.log2(max(hw,hh)))+1);
  for(let i=0;i<RT.nl;i++){const f=gl.createFramebuffer();kill.push(()=>gl.deleteFramebuffer(f));gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,RT.dc.t,i);RT.df_.push({f,w:max(1,hw>>i),h:max(1,hh>>i)});}
}
let W=0,H=0;
function resize(){const d=Q.dpr||self.devicePixelRatio||1,r=cv.getBoundingClientRect();const w=max(1,Math.round((r.width||innerWidth)*d)),h=max(1,Math.round((r.height||innerHeight)*d));
  if(w!==W||h!==H){W=cv.width=w;H=cv.height=h;}}
addEventListener('resize',resize);

// ---------- state ----------
const S={t:0,frame:0,yaw:0,pit:0,sac:null,lastSac:0,micro:0,mx:0,my:0,drift:[0,0],
  pupil:.17,pv:0,light:.3,hold:0,irr:.06,wet:.15,startle:0,squint:0,sleep:0,arouse:0,beat:0,beatT:0,
  zoom:0,zoomT:0,orbit:[0,0],orbitT:[0,0],cam:[0,0],blink:1,bl:null,nextBlink:3,lag:0,lagV:0,pb:1,boot:0,awake:false,glitch:0,spin:0,spinV:0,
  px:.12,py:-.08,sx:0,sy:0,down:0,downT:0,drag:null,last:-99,speed:0,idleTo:0,idle:[0,0],inside:true,preset:0,change:null,cur:[0,0,2.4],pan:[0,0],focus:.86,focusT:.86,mv:null,lamp:0,flash:0,lag2:[],still:0,stare:0};
const blink=(o={})=>{if(S.bl&&!o.force)return;S.bl={t:0,close:o.close||.075,hold:o.hold||.025,open:o.open||.20,amp:o.amp||1,then:o.then,from:S.blink};AU.blink();};

// ---------- eye movements ----------
function moveGaze(dt){
  const now=S.t,act=now-S.last<5&&S.inside;let ty,tp;const zk=1;
  if(act){ty=atan2(S.cur[0],2.75);tp=atan2(S.cur[1],2.75);}
  else if(calm){ty=tp=0;}
  else{if(now>S.idleTo){S.idleTo=now+.35+2.6*random()**2;if(random()<.28)S.idle=[atan2(S.cur[0],2.75),atan2(S.cur[1],2.75)];else S.idle=[(random()-.5)*.95,(random()-.55)*.42];}
    [ty,tp]=S.idle;}
  ty=clamp(ty,-.62,.62)*zk;tp=clamp(tp,-.36,.36)*zk;
  if(THEME.starts&&S.stare>.01){ty*=1-S.stare;tp*=1-S.stare;}
  if(S.sleep>.6){ty=sin(now*2.1)*.25*(sin(now*.7)>.2?1:.1);tp=-.10+.08*sin(now*1.7);}
  const ey=ty-S.yaw,ep=tp-S.pit,e=hypot(ey,ep);
  if(S.sac){const s=S.sac;s.p+=dt/s.d;const u=min(s.p,1),k=u*u*u*(10-15*u+6*u*u),o=1+.035*sin(PI*min(1,u*1.0))*u;
    S.yaw=s.a[0]+(s.b[0]-s.a[0])*k*o;S.pit=s.a[1]+(s.b[1]-s.a[1])*k*o;if(s.p>=1){S.sac=null;S.lastSac=now;}}
  else{
    if(e>.085&&now-S.lastSac>.07){S.sac={a:[S.yaw,S.pit],b:[S.yaw+ey*.97,S.pit+ep*.97],p:0,d:.022+.135*e};AU.move(e);
      if(!THEME.blinkGap&&e>.38&&random()<.45&&now>S.boot+2)blink({close:.06,open:.15,amp:.9});}
    else{const k=1-exp(-dt/.070);S.yaw+=ey*k;S.pit+=ep*k;}
    // fixation is never still: tremor, drift, microsaccades
    if(now>S.micro){S.micro=now+.35+random()*1.1;const q=calm?.3:1;S.mx=(random()-.5)*.018*q;S.my=(random()-.5)*.012*q;}
  }
  const k=1-exp(-dt/.012);S.drift[0]+=(S.mx+.0022*sin(now*3.1)+.0006*sin(now*170)-S.drift[0])*k;S.drift[1]+=(S.my+.0018*sin(now*2.3+1)+.0006*sin(now*190)-S.drift[1])*k;
}
function moveLids(dt){
  if(S.awake&&!S.bl&&S.t>S.nextBlink&&S.sleep<.5){S.nextBlink=S.t+(THEME.blinkGap?THEME.blinkGap():(1.8+random()*5.2)*(1-.55*S.irr));if(!(S.stare>.1))blink(THEME.blinkOpt||{});if(!THEME.blinkGap&&random()<.14)S.nextBlink=S.t+.38;}
  let b=0;const rest=ss(.25,1,S.sleep);
  if(S.bl){const q=S.bl;q.t+=dt;let t=q.t;
    if(t<q.close){let u=t/q.close;if(THEME.hitch)u=u<.5?u*1.24:u<.70?.62:.62+(u-.70)*1.267;b=mix(q.from,q.amp,u*u*(3-2*u));}
    else{if(q.then){const f=q.then;q.then=null;f();}
      t-=q.close;if(t<q.hold)b=q.amp;else{t=(t-q.hold)/q.open;if(t>=1){S.bl=null;b=0;THEME.onOpen();}else{if(THEME.hitch)t=t<.42?t*.9:t<.55?.378:.378+(t-.55)*1.382;const u=1-t;b=q.amp*u*u*(1+.6*t);}}}}
  if(!S.awake)b=1;
  S.blink=max(b,rest);
  const v=(S.blink-S.pb)/max(dt,1e-4);S.pb=S.blink;S.lagV+=(-S.lag*420-S.lagV*24+clamp(v,-16,16)*9)*dt;S.lag=clamp(S.lag+S.lagV*dt,-.5,.5);
}
const kd=(a,b,dt,t)=>a+(b-a)*(1-exp(-dt/t));
function moveBody(dt){
  const act=S.t-S.last;S.stare=clamp(S.stare+(THEME.starts&&act>8?dt*.16:-dt*1.6),0,1);THEME.tick?.(S,dt);
  S.hold=kd(S.hold,S.down&&!S.drag&&S.t-S.downT>.13?1:0,dt,S.down?.16:.30);
  S.sleep=act>45&&!THEME.starts?min(1,S.sleep+dt*.14):max(0,S.sleep-dt*2.2);
  S.startle=kd(S.startle,0,dt,.55);S.glitch=kd(S.glitch,0,dt,.16);
  S.irr=clamp(S.irr+(S.hold*.055-(S.irr>.06?.020:0))*dt,.04,1);S.wet=kd(S.wet,.15+.85*S.irr,dt,2.5);
  S.speed=kd(S.speed,0,dt,.25);S.arouse=kd(S.arouse,clamp(S.speed*.25,0,1),dt,.8);
  S.squint=kd(S.squint,.75*S.hold+.25*S.irr,dt,.12);
  // light reflex: quick to close, slow to open, never quite steady
  const cd=hypot(S.cur[0]-sin(S.yaw),S.cur[1]-sin(S.pit)),near=exp(-cd*cd*2.2);
  S.flash=kd(S.flash,0,dt,.55);S.lamp=kd(S.lamp,max(S.hold,S.flash),dt,.07);
  S.lag2.push([S.t,THEME.clickLight?S.lamp:S.hold]);while(S.lag2.length>2&&S.lag2[1][0]<S.t-.2)S.lag2.shift();
  const L=clamp(.34+(THEME.clickLight?.10:.26)*near+1.0*S.lag2[0][1]-.30*S.arouse-.20*S.startle-.35*ss(.3,.8,S.zoom),0,1);
  S.light=kd(S.light,L,dt,L>S.light?.16:.85);
  const hip=.006*sin(S.t*1.27)+.005*sin(S.t*2.31+1)+.003*sin(S.t*4.7),tg=mix(.315,THEME.minPupil||.082,Math.pow(S.light,.72))+hip+.006*S.beat;
  S.pv+=((tg-S.pupil)*95-S.pv*17)*dt;S.pupil=clamp(S.pupil+S.pv*dt,.07,.34);
  const bpm=THEME.bpm?THEME.bpm(S):58+46*S.irr+24*S.arouse+34*S.hold;S.beatT+=dt*bpm/60;if(S.beatT>=1){S.beatT-=1;AU.beat();}
  const p=S.beatT;S.beat=exp(-p*p*160)+.55*exp(-((p-.24)**2)*190);
  {const A=W/max(H,1),h0=frameH(A),o=h0*exp(-S.zoom*LZ);S.zoom=kd(S.zoom,S.zoomT,dt,.20);const n=h0*exp(-S.zoom*LZ),mx=(h0-n)*A,my=h0-n; // whatever is under the pointer stays under it
    S.pan[0]=clamp(S.pan[0]+S.px*(o-n)*A,-mx,mx);S.pan[1]=clamp(S.pan[1]+S.py*(o-n),-my,my);}
  for(const i of [0,1]){if(!S.drag)S.orbitT[i]=kd(S.orbitT[i],0,dt,2.2);S.orbit[i]=kd(S.orbit[i],S.orbitT[i],dt,.12);}
  S.cam[0]=kd(S.cam[0],calm?0:S.sx*.16,dt,.5);S.cam[1]=kd(S.cam[1],calm?0:S.sy*.10,dt,.5);
  S.focus=kd(S.focus,mix(.86,S.focusT,ss(.02,.12,S.zoom)),dt,.16);
  S.spinV=kd(S.spinV,.10+2.4*S.hold+.5*S.arouse,dt,.4);S.spin+=S.spinV*dt;
  S.sx=kd(S.sx,S.px,dt,.018);S.sy=kd(S.sy,S.py,dt,.018);
}
// ---------- camera, lights, constants ----------
const LZ=Math.log(15),frameH=a=>{const f=THEME.frame;return a>1.62?f:min(f*1.62/a,1.5*f/.8);};
let camInfo={};
function setup(){
  const a=cv.width/cv.height,z=exp(S.zoom*LZ),hh=frameH(a)/z,D=8;
  const g=[sin(S.yaw+S.drift[0])*cos(S.pit+S.drift[1]),sin(S.pit+S.drift[1]),cos(S.yaw+S.drift[0])*cos(S.pit+S.drift[1])];
  const zk=ss(.02,.35,S.zoom),tg=[(a<1?0:a>1.62?.02:-.05)+S.pan[0],-.02+S.pan[1],.78];
  const oy=S.orbit[0]+S.cam[0]/z,op=S.orbit[1]+S.cam[1]/z;
  const e=[tg[0]+D*sin(oy)*cos(op),tg[1]+D*sin(op),tg[2]+D*cos(oy)*cos(op)],f=norm([tg[0]-e[0],tg[1]-e[1],tg[2]-e[2]]),r=norm(cross(f,[0,1,0])),u=cross(r,f);
  const ty=hh/(D-.15),tx=ty*a,V=view(e,tg,[0,1,0]);
  F.set(mul(persp(tx,ty,3,14),V),0);
  // cursor light sits exactly under the pointer, in front of the eye
  const dz=mix(1.65,1.25,zk),k=(D-dz)*1,cx=S.sx*tx*k,cy=S.sy*ty*k,cur=[0,1,2].map(i=>e[i]+f[i]*k+r[i]*cx+u[i]*cy);
  S.cur=cur;const L=THEME.light?THEME.light(S,cur):cur;
  const kdv=norm(THEME.key),kc=[-.15,0,.55];F.set(mul(ortho(2.6,1,9),view(kc.map((c,i)=>c+kdv[i]*5),kc,[0,1,0])),16);
  F.set(mul(THEME.curP(),view(L,[.1,0,.4],[0,1,0])),32);
  const X=norm(cross([0,1,0],g)),Y=cross(g,X);F.set([...X,0,...Y,0,...g,0,0,0,0,1],48);
  put('cam',...e,S.t);put('camR',...r,tx);put('camU',...u,ty);
  put('camF',...f,S.focus);
  const wide=S.startle*.10-S.squint*.15;
  put('lid',.425+(S.pit>0?.42:.60)*S.pit+wide,.505-.20*S.pit-S.squint*.13+S.startle*.03,S.blink,.06*S.pit-.02*S.squint);
  put('gaze',...g,S.lag);
  put('key',...kdv,THEME.keyI(S));put('keyC',...THEME.keyC(S),sig.flick);
  put('cur',...L,THEME.curI(S));put('curC',...THEME.curC(S),S.hold);
  put('pup',S.pupil,ss(.05,1,S.irr),S.wet,0);
  put('misc',S.zoom,S.beat,THEME.starts?S.stare:S.spin,S.frame%1024);
  put('res',RT.w,RT.h,(RT.h/1440)*THEME.dof*Math.pow(z,.72),S.boot);
  const A0=[g[0]*1.1,g[1]*1.1,g[2]*1.1];S.mv=new Float32Array(view(A0,[A0[0],A0[1],A0[2]+1],[0,1,0]));camInfo={tx,ty};
}
// ---------- autofocus: read the depth under the pointer without stalling ----------
let afB=null,afS=null;const afD=new Float32Array(4);
function autofocus(){
  if(!afB){afB=gl.createBuffer();gl.bindBuffer(gl.PIXEL_PACK_BUFFER,afB);gl.bufferData(gl.PIXEL_PACK_BUFFER,16,gl.STREAM_READ);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);}
  if(afS){const s=gl.clientWaitSync(afS,0,0);if(s===gl.TIMEOUT_EXPIRED)return;gl.deleteSync(afS);afS=null;gl.bindBuffer(gl.PIXEL_PACK_BUFFER,afB);gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,afD);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);if(afD[3]>-1&&afD[3]<2.2)S.focusT=afD[3];return;}
  if(S.zoom<.02)return;gl.bindFramebuffer(gl.FRAMEBUFFER,RT.s.f);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,afB);gl.readPixels(clamp(floor((S.px*.5+.5)*RT.w),0,RT.w-1),clamp(floor((S.py*.5+.5)*RT.h),0,RT.h-1),1,1,gl.RGBA,gl.FLOAT,0);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);afS=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
}
// ---------- one frame ----------
function draw(m,o,vals,n){use(o,vals);gl.bindVertexArray(m.v);if(n)gl.drawElementsInstanced(gl.TRIANGLES,m.n,gl.UNSIGNED_INT,0,n);else gl.drawElements(gl.TRIANGLES,m.n,gl.UNSIGNED_INT,0);}
const memo={};const moved=(k,v,e)=>{const b=memo[k];if(b&&v.every((x,i)=>abs(x-b[i])<e))return false;memo[k]=v;return true;};
function render(){
  resize();targets();setup();pushFrame();THEME.pre?.();
  gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.depthMask(true);
  gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.5,2);
  const pose=[F[SLOT.lid],F[SLOT.lid+1],F[SLOT.lid+2]*1.5,F[SLOT.lid+3],F[SLOT.gaze]*.6,F[SLOT.gaze+1]*.6,S.lag*.2,scale];
  for(const [f,i] of [[fK,1],[fC,2]]){if(!moved(i,i===1?pose:[...pose,F[SLOT.cur]*.4,F[SLOT.cur+1]*.4,F[SLOT.cur+2]*.4],.0035))continue;into(f);gl.clear(gl.DEPTH_BUFFER_BIT);draw(mSkinLo,P.sSkin,{uPass:i,...T.sskin});draw(mLash,P.sLash,{uPass:i},mLash.count);THEME.cast?.(i);}
  gl.disable(gl.POLYGON_OFFSET_FILL);
  // what the cornea sees: the same lids and lashes, from its own apex
  if(moved(3,pose,.005)){into(T.mirF);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);draw(mSkinLo,P.mSkin,{uMV:S.mv});draw(mLash,P.mLash,{uPass:3,uMV:S.mv},mLash.count);mips(T.mir);}
  gl.disable(gl.DEPTH_TEST);into(RT.bg);use(P.bg,{});quad();gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0,0,0,0);into(RT.ms);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const L={uPass:0,tSK:shK,tSC:shC,tSKd:shK,tSCd:shC,tMir:T.mir,...THEME.uni()};
  draw(S.zoom>.22?mSkinHi:mSkinMid,P.skin,{...L,...T.skin});draw(mLash,P.lash,L,mLash.count);draw(mFuzz,P.fuzz,L,mFuzz.count);arr(mPart,P.part,L);
  if(S.blink<.995){draw(mGlobe,P.globe,{...L,...T.eye});draw(S.zoom>.22?mFloorHi:mFloorMid,P.floor,{...L,...T.eye});}
  gl.depthRange(1,1);use(P.bg2,{tB:RT.bg.c[0]});quad();gl.depthRange(0,1);
  gl.disable(gl.DEPTH_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,RT.ms.f);for(const [k,t] of [[0,RT.s],[1,RT.df]]){gl.readBuffer(gl.COLOR_ATTACHMENT0+k);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,t.f);gl.blitFramebuffer(0,0,RT.w,RT.h,0,0,RT.w,RT.h,gl.COLOR_BUFFER_BIT,gl.NEAREST);}gl.readBuffer(gl.COLOR_ATTACHMENT0);
  autofocus();
  const pass=(o,to,v)=>{into(to);use(o,v);quad();};
  pass(P.sssd,RT.df_[0],{tS:RT.df.c[0],uL:0});
  for(let i=1;i<RT.nl;i++){gl.bindTexture(gl.TEXTURE_2D,RT.dc.t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_BASE_LEVEL,i-1);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAX_LEVEL,i-1);pass(P.sssd,RT.df_[i],{tS:RT.dc,uL:0});}
  gl.bindTexture(gl.TEXTURE_2D,RT.dc.t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_BASE_LEVEL,0);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAX_LEVEL,RT.nl-1);
  pass(P.sss,RT.m,{tS:RT.s.c[0],tD0:RT.df.c[0],tDc:RT.dc});
  if(!calm){into(RT.m);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.colorMask(true,true,true,false);use(P.rain,{});gl.bindVertexArray(emptyVAO);gl.drawArraysInstanced(gl.TRIANGLES,0,6,floor(150*(1-ss(.0,.35,S.zoom))));gl.colorMask(true,true,true,true);gl.disable(gl.BLEND);}
  pass(P.glow,RT.g,{tS:RT.m.c[0]});mips(RT.gt);pass(P.halo,RT.h2,{tG:RT.gt});
  pass(P.coc,RT.c,{tS:RT.m.c[0]});pass(P.dof,RT.d,{tC:RT.c.c[0]});pass(P.fill,RT.e,{tC:RT.d.c[0]});
  pass(P.film,null,{uSh:.55*ss(1.05,.60,scale),tS:RT.m.c[0],tD:RT.e.c[0],tH:RT.h2.c[0]});
}
function step(dt){for(let n=max(1,Math.ceil(dt/.006)),i=0;i<n;i++){const h=dt/n;S.t+=h;moveGaze(h);moveLids(h);moveBody(h);}
  if(S.awake)S.boot=min(1,S.boot+dt/1.4);S.frame++;}

// ---------- pacing: start light, climb while the graphics card has room, never queue up frames ----------
const soft=/swiftshader|llvmpipe|softpipe|basic render|software/i.test(GPU_NAME);
const STEPS=[.22,.27,.33,.40,.48,.57,.67,.80,1,1.2,1.45];
const gov={ref:16.7,iv:[],gpu:0,q:[],n:0,wait:20,cap:99,up:0,fps:0,k:0};
const snap=s=>{let b=0;STEPS.forEach((x,i)=>{if(x<=s+.001)b=i;});return b;};
function govStart(){resize();const px=W*H;gov.k=Q.fixed?8:snap(sqrt((soft?9e4:Q.px)/px));if(!Q.fixed)gov.k=min(gov.k,8);scale=Q.fixed?1:STEPS[gov.k];}
const budget=()=>max(gov.ref,4.1);
function govern(ms){ // ms: time since the last drawn frame
  gov.fps=gov.fps?mix(gov.fps,1000/ms,.06):1000/ms;if(Q.fixed)return;gov.iv.push(ms);if(gov.iv.length>24)gov.iv.shift();gov.wait-=ms>45?5:1;if(gov.wait>0||gov.iv.length<(ms>45?2:6))return;
  const s=[...gov.iv].sort((a,b)=>a-b),med=s[s.length>>1],T=max(gov.ref,5.5),load=gov.gpu?max(gov.gpu/(T*.68),med>T*1.6&&gov.gpu>T*.5?med/T:0):med/(max(gov.ref,5.5)*1.12);
  const set=k=>{gov.k=k;scale=STEPS[k];gov.wait=14;gov.up=0;gov.iv=[];gov.gpu=0;};
  if(load>1.05&&gov.k>0){let k=min(gov.k-1,snap(scale*sqrt(1/load)));gov.cap=gov.k-1;gov.capT=S.t;gov.hold=min((gov.hold||8)*3,600);set(max(0,k));}
  else if(load<(gov.gpu?.62:.97)){if(gov.cap<99&&S.t-gov.capT>gov.hold)gov.cap=99;const nk=gov.k+1;if(++gov.up>10&&nk<STEPS.length&&STEPS[nk]<=Q.max&&nk<=gov.cap&&(STEPS[nk]<=1||gov.gpu&&load<.40)&&(!gov.gpu||load*(STEPS[nk]/scale)**2<.95))set(nk);}
  else gov.up=0;}
function timeGPU(fn){
  if(!tq||S.frame%3||gov.q.length>3){fn();return;}
  const q=gl.createQuery();gl.beginQuery(tq.TIME_ELAPSED_EXT,q);fn();gl.endQuery(tq.TIME_ELAPSED_EXT);gov.q.push([q,scale]);
  while(gov.q.length&&gl.getQueryParameter(gov.q[0][0],gl.QUERY_RESULT_AVAILABLE)){const [x,sc]=gov.q.shift();if(sc===scale&&!gl.getParameter(tq.GPU_DISJOINT_EXT)){const m=gl.getQueryParameter(x,gl.QUERY_RESULT)/1e6;if(m>.05)gov.gpu=gov.gpu?mix(gov.gpu,m,.25):m;}gl.deleteQuery(x);}
}
// P shows the numbers: handy when something feels slow
let box=null;function stats(){if(!box)return;if(S.t<box.t)return;box.t=S.t+.25;box.textContent=GPU_NAME.replace(/^ANGLE \(|\)$/g,'').slice(0,90)+(soft?'  << no graphics card in use: turn on hardware acceleration in the browser settings':'')+`\n${gov.fps.toFixed(0)} fps, graphics card ${gov.gpu?gov.gpu.toFixed(1)+' ms':'time not available'}, drawing ${RT.w} x ${RT.h} for ${W} x ${H}`;}
function toggleStats(){if(box){box.remove();box=null;return;}box=document.createElement('pre');box.t=0;box.style.cssText='position:absolute;left:12px;top:10px;margin:0;color:#fff;font:13px/1.5 ui-monospace,Consolas,monospace;text-shadow:0 0 4px #000,0 1px 2px #000;pointer-events:none;white-space:pre-wrap';document.body.append(box);}

// ---------- input: everything happens on the eye itself ----------
let hideT=0;
function point(e){const r=cv.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=1-(e.clientY-r.top)/r.height*2;
  const d=hypot(x-S.px,y-S.py);S.speed=min(6,S.speed+d*2.2);if(S.sleep>.3)wake();
  if(S.drag){S.orbitT[0]=clamp(S.orbitT[0]-(x-S.px)*1.1,-.75,.75);S.orbitT[1]=clamp(S.orbitT[1]-(y-S.py)*.7,-.42,.42);}
  S.px=x;S.py=y;S.last=S.t;S.inside=true;}
function wake(){S.sleep=min(S.sleep,.24);S.startle=1;S.last=S.t;S.glitch=1;}
const next=n=>{if(S.change!==null)return;S.change=n;blink({force:true,close:.085,hold:.16,open:.30,then:()=>{S.preset=((n%THEME.presets)+THEME.presets)%THEME.presets;THEME.iris(S.preset,random()*1000);S.change=null;S.startle=.7;S.glitch=1;AU.change();}});};
const ptr=new Map();let pinch=0,tap=0;
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('pointerdown',e=>{AU.start();ptr.set(e.pointerId,e);try{cv.setPointerCapture(e.pointerId);}catch{}point(e);
  if(ptr.size===2){const [a,b]=[...ptr.values()];pinch=hypot(a.clientX-b.clientX,a.clientY-b.clientY);S.down=0;return;}
  if(e.button===2||e.button===1||e.shiftKey){S.drag=1;e.preventDefault();return;}
  S.down=1;S.downT=S.t;});
addEventListener('pointermove',e=>{if(ptr.has(e.pointerId))ptr.set(e.pointerId,e);
  if(ptr.size===2){const [a,b]=[...ptr.values()],d=hypot(a.clientX-b.clientX,a.clientY-b.clientY);S.zoomT=clamp(S.zoomT+(d-pinch)*.0028,0,1);pinch=d;S.last=S.t;return;}
  point(e);},{passive:true});
const lift=e=>{ptr.delete(e.pointerId);S.drag=null;if(!S.down)return;S.down=0;
  if(S.t-S.downT<.22&&e.type==='pointerup'){ // a poke
    if(THEME.click){THEME.click();return;}
    if(S.t-tap<.33){tap=-9;next(S.preset+1);return;}tap=S.t;
    if(THEME.click){THEME.click();return;}
    S.flash=1;S.irr=min(1,S.irr+.07);AU.poke();}
  else S.startle=.35;};
addEventListener('pointerup',lift);addEventListener('pointercancel',lift);
document.addEventListener('pointerleave',()=>{S.inside=false;S.idleTo=S.t+.9;S.idle=[atan2(S.cur[0]*1.3,2.75),atan2(S.cur[1]*1.3,2.75)];});
cv.addEventListener('wheel',e=>{e.preventDefault();const k=e.deltaMode===1?28:1;S.zoomT=clamp(S.zoomT-e.deltaY*k*.00062,0,1);S.last=S.t;},{passive:false});
addEventListener('keydown',e=>{const k=e.key.toLowerCase();S.last=S.t;AU.start();
  if(k===' '){e.preventDefault();blink({hold:.12});}else if(k==='f'){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.().catch(()=>{});}
  else if(k==='m')AU.mute();else if(k==='p')toggleStats();else if(k>='1'&&k<='4')THEME.setMode(+k-1);});

// ---------- boot ----------
// wait until the card has finished what it was given, so loading never freezes the browser
const idle=async()=>{const f=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();for(let i=0;i<900;i++){await new Promise(r=>setTimeout(r,4));if(gl.clientWaitSync(f,0,0)!==gl.TIMEOUT_EXPIRED)break;}gl.deleteSync(f);};
async function boot(){
  if(soft&&!self.EYE_Q&&!/[?&]run/.test(location.search)){cv.remove();note();return;}
  govStart();
  const need=[...progs],pend=()=>psc&&need.some(o=>!gl.getProgramParameter(o.p,psc.COMPLETION_STATUS_KHR));
  while(pend())await new Promise(r=>setTimeout(r,16));
  for(const o of need){ready(o);if(!psc)await new Promise(r=>setTimeout(r));}
  put('lid',.425,.505,0,0);put('gaze',0,0,1,0);put('res',1,1,1,1);pushFrame();
  gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);bakeNoise();
  for(const job of THEME.bakes()){job();gl.flush();await idle();}
  THEME.iris(0,THEME.seed);
  let last=performance.now();
  // at most two frames on their way to the screen, so the picture keeps up with the mouse and the rest of the PC stays smooth
  const sync=[];let seen=last,gaps=[],away=false;document.addEventListener('visibilitychange',()=>{away=true;});
  const go=t=>{requestAnimationFrame(go);if(self.EYE_MANUAL)return;const gap=t-seen;seen=t;if(gap>1&&gap<60){gaps.push(gap);if(gaps.length>40){gaps.sort((a,b)=>a-b);gov.ref=clamp(gaps[8],2,34);gaps=[];}}
    if(away||gap>4000){away=false;last=t-16;gov.iv=[];gov.wait=6;} // back from another tab; a slow frame is not that
    while(sync.length&&gl.clientWaitSync(sync[0],0,0)!==gl.TIMEOUT_EXPIRED)gl.deleteSync(sync.shift());if(sync.length>1)return;
    const ms=t-last;if(ms<budget()*.86)return;last=t;govern(ms);step(min(ms/1000,.05));timeGPU(render);sync.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0));gl.flush();stats();};
  self.EYE={P,S,THEME,step,render,setup,next,blink,gov,get scale(){return scale;}};
  // the page opens on a still of this same frame, so the live eye starts open and simply takes over
  Object.assign(S,{awake:true,blink:0,pb:0,boot:1,nextBlink:S.t+2.6,last:S.t});let shown=0;const reveal=()=>{if(++shown<4)return requestAnimationFrame(reveal);document.documentElement.classList.add('live');};
  if(!self.EYE_MANUAL)requestAnimationFrame(reveal);
  requestAnimationFrame(go);
}
boot().catch(e=>{console.warn(e);self.EYE_ERR=String(e);cv.remove();});

}
