enable subgroups;
// Ordinary linear DSP. No inference, weights, model or neural processing.
struct Params {
  kernelLength: u32, hrirLength: u32, objectCount: u32, frames: u32,
  historyFrames: u32, pad0: u32, pad1: u32, pad2: u32,
};
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> hrir: array<f32>;
@group(0) @binding(2) var<storage, read> objects: array<f32>;
@group(0) @binding(3) var<storage, read> input: array<f32>;
@group(0) @binding(4) var<storage, read_write> kernels: array<f32>;
@group(0) @binding(5) var<storage, read_write> output: array<f32>;
// Partitioned FFT stereo matrix. The CPU compiles the identical FIR spectra.
@group(0) @binding(6) var<storage, read> kernelSpectrum: array<vec2<f32>>;
@group(0) @binding(7) var<storage, read_write> inputSpectrum: array<vec2<f32>>;
var<workgroup> fftData: array<vec2<f32>, 512>;

// FIX17: p.pad0 is the latest hop's ring slot and p.pad1 is parts+2.
// Two spare slots prevent the second hop overwriting history still used by the first.
@compute @workgroup_size(256)
fn seedFDL(@builtin(local_invocation_index) physicalLane:u32, @builtin(workgroup_id) group:vec3<u32>, @builtin(subgroup_invocation_id) sgLane:u32, @builtin(subgroup_size) sgSize:u32) {
  let lane=logicalLane(physicalLane,sgLane,sgSize);
  let age=group.x; let channel=group.y;
  let base=i32(p.kernelLength)-1+256-i32(age*256u)-256;
  for(var k=0u;k<2u;k+=1u) {
    let bin=lane+k*256u; let index=base+i32(bin);
    var x=0.0;
    if(index>=0&&index<i32(p.historyFrames)){x=input[channel*p.historyFrames+u32(index)];}
    fftData[reverse9(bin)]=vec2<f32>(x,0.0);
  }
  workgroupBarrier(); fft512(lane,false,sgSize);
  let slot=(p.pad0+p.pad1-age)%p.pad1;
  let offset=(channel*p.pad1+slot)*512u;
  inputSpectrum[offset+lane]=fftData[lane];
  inputSpectrum[offset+lane+256u]=fftData[lane+256u];
}

@compute @workgroup_size(256)
fn inputStreamFFT(@builtin(local_invocation_index) physicalLane:u32, @builtin(workgroup_id) group:vec3<u32>, @builtin(subgroup_invocation_id) sgLane:u32, @builtin(subgroup_size) sgSize:u32) {
  let lane=logicalLane(physicalLane,sgLane,sgSize);
  let hop=group.x; let channel=group.y;
  for(var k=0u;k<2u;k+=1u) {
    let bin=lane+k*256u;
    fftData[reverse9(bin)]=vec2<f32>(input[channel*p.historyFrames+hop*256u+bin],0.0);
  }
  workgroupBarrier(); fft512(lane,false,sgSize);
  let slot=(p.pad0+p.pad1-1u+hop)%p.pad1;
  let offset=(channel*p.pad1+slot)*512u;
  inputSpectrum[offset+lane]=fftData[lane];
  inputSpectrum[offset+lane+256u]=fftData[lane+256u];
}

@compute @workgroup_size(256)
fn convolveFDL(@builtin(local_invocation_index) physicalLane:u32, @builtin(workgroup_id) group:vec3<u32>, @builtin(subgroup_invocation_id) sgLane:u32, @builtin(subgroup_size) sgSize:u32) {
  let lane=logicalLane(physicalLane,sgLane,sgSize);
  let hop=group.x; let ear=group.y; let parts=p.kernelLength/256u;
  let position=(p.pad0+p.pad1-1u+hop)%p.pad1;
  for(var k=0u;k<2u;k+=1u) {
    let bin=lane+k*256u; var value=vec2<f32>(0.0);
    for(var channel=0u;channel<2u;channel+=1u) {
      for(var part=0u;part<parts;part+=1u) {
        let slot=(position+p.pad1-part)%p.pad1;
        let x=(channel*p.pad1+slot)*512u+bin;
        let h=((ear*2u+channel)*parts+part)*512u+bin;
        value+=complexMul(inputSpectrum[x],kernelSpectrum[h]);
      }
    }
    fftData[reverse9(bin)]=value;
  }
  workgroupBarrier(); fft512(lane,true,sgSize);
  output[ear*p.frames+hop*256u+lane]=fftData[256u+lane].x/512.0;
}

fn reverse9(i: u32) -> u32 { return reverseBits(i) >> 23u; }
fn complexMul(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> {
  return vec2<f32>(a.x*b.x-a.y*b.y, a.x*b.y+a.y*b.x);
}
// Subgroup lane IDs are not assumed to equal local invocation IDs.
// Elect one leader per subgroup to allocate a unique, contiguous logical chunk.
var<workgroup> nextLogicalChunk: atomic<u32>;
fn logicalLane(physical:u32, sgLane:u32, sgSize:u32) -> u32 {
  if(physical==0u){atomicStore(&nextLogicalChunk,0u);}
  workgroupBarrier();
  var chunk=0u;
  if(sgLane==0u){chunk=atomicAdd(&nextLogicalChunk,sgSize);}
  let base=subgroupBroadcastFirst(chunk);
  workgroupBarrier();
  return base+sgLane;
}
fn fft512(lane:u32, inverse:bool, sgSize:u32) {
  var a=fftData[lane]; var b=fftData[lane+256u];
  let sign=select(-1.0,1.0,inverse);
  for(var span=2u;span<=sgSize;span*=2u) {
    let half=span/2u;
    let angle=sign*6.283185307179586*f32(lane%half)/f32(span);
    let w=vec2<f32>(cos(angle),sin(angle));
    let pa=subgroupShuffleXor(a,half); let pb=subgroupShuffleXor(b,half);
    a=select(pa-complexMul(a,w),a+complexMul(pa,w),(lane&half)==0u);
    b=select(pb-complexMul(b,w),b+complexMul(pb,w),(lane&half)==0u);
  }
  fftData[lane]=a; fftData[lane+256u]=b;
  workgroupBarrier();
  for(var span=sgSize*2u;span<=512u;span*=2u) {
    let half=span/2u; let j=lane%half;
    let i=(lane/half)*span+j;
    let angle=sign*6.283185307179586*f32(j)/f32(span);
    let u=fftData[i]; let v=complexMul(fftData[i+half],vec2<f32>(cos(angle),sin(angle)));
    workgroupBarrier(); fftData[i]=u+v; fftData[i+half]=u-v; workgroupBarrier();
  }
}

@compute @workgroup_size(256)
fn inputFFT(@builtin(local_invocation_index) physicalLane:u32, @builtin(workgroup_id) group:vec3<u32>, @builtin(subgroup_invocation_id) sgLane:u32, @builtin(subgroup_size) sgSize:u32) {
  let lane=logicalLane(physicalLane,sgLane,sgSize);
  let parts=p.kernelLength/256u;
  let part=group.x;let channel=group.y;let hop=group.z;
  let base=i32(p.kernelLength)-1+i32(hop*256u)-i32(part*256u)-256;
  for(var k=0u;k<2u;k+=1u){
    let bin=lane+k*256u;let index=base+i32(bin);
    var x=0.0;
    if(index>=0&&index<i32(p.historyFrames)){x=input[channel*p.historyFrames+u32(index)];}
    fftData[reverse9(bin)]=vec2<f32>(x,0.0);
  }
  workgroupBarrier();fft512(lane,false,sgSize);
  let offset=((hop*2u+channel)*parts+part)*512u;
  inputSpectrum[offset+lane]=fftData[lane];inputSpectrum[offset+lane+256u]=fftData[lane+256u];
}

@compute @workgroup_size(256)
fn convolveFFT(@builtin(local_invocation_index) physicalLane:u32, @builtin(workgroup_id) group:vec3<u32>, @builtin(subgroup_invocation_id) sgLane:u32, @builtin(subgroup_size) sgSize:u32) {
  let lane=logicalLane(physicalLane,sgLane,sgSize);
  let hop=group.x;let ear=group.y;let parts=p.kernelLength/256u;
  for(var k=0u;k<2u;k+=1u){
    let bin=lane+k*256u;var value=vec2<f32>(0.0);
    for(var channel=0u;channel<2u;channel+=1u){
      for(var part=0u;part<parts;part+=1u){
        let x=((hop*2u+channel)*parts+part)*512u+bin;
        let h=((ear*2u+channel)*parts+part)*512u+bin;
        value+=complexMul(inputSpectrum[x],kernelSpectrum[h]);
      }
    }
    fftData[reverse9(bin)]=value;
  }
  workgroupBarrier();fft512(lane,true,sgSize);
  output[ear*p.frames+hop*256u+lane]=fftData[256u+lane].x/512.0;
}

fn hrtfSample(direction: u32, ear: u32, t: i32) -> f32 {
  if (t < 0 || t >= i32(p.hrirLength)) { return 0.0; }
  return hrir[(direction * 2u + ear) * p.hrirLength + u32(t)];
}
@compute @workgroup_size(64)
fn buildSphere(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= 4u * p.kernelLength) { return; }
  let row = i / p.kernelLength;
  let ear = row / 2u;
  let source = row % 2u;
  let tap = i % p.kernelLength;
  var value = 0.0;
  for (var o = 0u; o < p.objectCount; o += 1u) {
    let b = o * 16u;
    let time = f32(tap) - objects[b];
    let lo = i32(floor(time));
    if (lo < -1 || lo >= i32(p.hrirLength)) { continue; }
    let f = time - floor(time);
    var h = 0.0;
    for (var d = 0u; d < 3u; d += 1u) {
      let direction = u32(round(objects[b + 1u + d]));
      h += objects[b + 4u + d] * (hrtfSample(direction, ear, lo) * (1.0 - f) + hrtfSample(direction, ear, lo + 1) * f);
    }
    value += h * objects[b + 7u + source];
  }
  kernels[i] = value;
}
@compute @workgroup_size(64)
fn convolve(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= 2u * p.frames) { return; }
  let ear = i / p.frames;
  let frame = i % p.frames;
  var value = 0.0;
  for (var channel = 0u; channel < 2u; channel += 1u) {
    let ibase = channel * p.historyFrames + p.kernelLength - 1u + frame;
    let kbase = (ear * 2u + channel) * p.kernelLength;
    for (var tap = 0u; tap < p.kernelLength; tap += 1u) {
      value += input[ibase - tap] * kernels[kbase + tap];
    }
  }
  output[i] = value;
}
