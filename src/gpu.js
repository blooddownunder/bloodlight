// Interpolate a Blood-generated 3D color table in the worker. This path is
// limited to slider drags, where responsiveness matters more than precision.
const code = `
@group(0) @binding(0) var<storage, read> inputPixels: array<u32>;
@group(0) @binding(1) var<storage, read_write> outputPixels: array<u32>;
@group(0) @binding(2) var lut: texture_3d<f32>;
@group(0) @binding(3) var linearSampler: sampler;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let color = unpack4x8unorm(inputPixels[id.x]);
  let size = f32(textureDimensions(lut).x);
  let uvw = (color.rgb * (size - 1.0) + 0.5) / size;
  let graded = textureSampleLevel(lut, linearSampler, uvw, 0.0);
  outputPixels[id.x] = pack4x8unorm(vec4f(graded.rgb, color.a));
}`

export async function createGPU(edge, maxSide) {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) return null
  const device = await adapter.requestDevice()
  const { STORAGE, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
  })
  const size = Math.ceil(maxSide * maxSide / 128) * 512
  const input = device.createBuffer({ size, usage: STORAGE | COPY_DST })
  const output = device.createBuffer({ size, usage: STORAGE | COPY_SRC })
  const staging = device.createBuffer({ size, usage: COPY_DST | MAP_READ })
  const extent = [edge, edge, edge]
  const lut = device.createTexture({
    size: extent, dimension: '3d', format: 'rgba8unorm',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  })
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' })
  const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
    entries: [{ buffer: input }, { buffer: output }, lut.createView(), sampler].map((resource, binding) => ({ binding, resource })) })
  return async (source, table, destination) => {
    const n = source.byteLength
    device.queue.writeBuffer(input, 0, source)
    device.queue.writeTexture({ texture: lut }, table, { bytesPerRow: edge * 4, rowsPerImage: edge }, extent)
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(Math.ceil(n / 512))
    pass.end()
    encoder.copyBufferToBuffer(output, 0, staging, 0, n)
    device.queue.submit([encoder.finish()])
    await staging.mapAsync(GPUMapMode.READ, 0, n)
    try { destination.set(new Uint8Array(staging.getMappedRange(0, n))) }
    finally { staging.unmap() }
  }
}
