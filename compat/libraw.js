// Only the separately installed compatibility build resolves this module.
import LibRaw from 'libraw-wasm-nothread'

export async function decodeLibRaw(bytes) {
  const raw = new LibRaw()
  try {
    await raw.open(bytes, { useCameraWb: true, outputColor: 1, outputBps: 8 })
    const meta = await raw.metadata()
    const image = await raw.imageData()
    if (!image || image.bits !== 8 || image.colors !== 3) throw new Error('Unsupported camera format')
    const { width, height, data } = image
    const rgba = new ImageData(width, height)
    for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
      rgba.data[j] = data[i]
      rgba.data[j + 1] = data[i + 1]
      rgba.data[j + 2] = data[i + 2]
      rgba.data[j + 3] = 255
    }
    return {
      bitmap: await createImageBitmap(rgba),
      meta: { decoder: 'LibRaw', camera: meta?.camera_model, iso: meta?.iso_speed, time: meta?.shutter,
        aperture: meta?.aperture, focal: meta?.focal_len },
    }
  } finally {
    raw.dispose()
  }
}
