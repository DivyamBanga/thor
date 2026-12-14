// Surface detail textures (baked in Blender, see tools/blender/textures): two RGBA texture arrays
// holding neutral PBR detail per surface family. worldMaterial samples them by KIND.
//   TEX.uTexA  rgb = albedo luminance modulation (mean 0.5), roughness, cavity AO   a = height
//   TEX.uTexB  rg  = tangent normal slopes (enc t*0.25+0.5)
import * as THREE from 'three'

export const TEXTURE_LAYERS = ['stone', 'rock', 'wood', 'shingle', 'thatch', 'turf', 'marble', 'metal', 'cloth']

// 1x1 neutral placeholders: materials work (flat detail) until the real arrays are swapped in
function placeholder(rgba) {
  const data = new Uint8Array(TEXTURE_LAYERS.length * 4)
  for (let i = 0; i < TEXTURE_LAYERS.length; i++) data.set(rgba, i * 4)
  const t = new THREE.DataArrayTexture(data, 1, 1, TEXTURE_LAYERS.length)
  t.needsUpdate = true
  return t
}

export const TEX = {
  uTexA: { value: placeholder([128, 200, 255, 128]) },
  uTexB: { value: placeholder([128, 128, 128, 255]) },
}

let loading = null

/**
 * Fetch, decode and upload the texture arrays. Safe to call twice; failures leave the neutral
 * placeholders in place (the game still renders, just without micro detail).
 * @param {THREE.WebGLRenderer} renderer used to pre-upload and to read max anisotropy
 * @param {{ size?: number }} opts size: layer resolution (default 1024; 512 on low tier)
 */
export function loadSurfaceTextures(renderer, { size = 1024 } = {}) {
  if (loading) return loading
  const base = `${import.meta.env.BASE_URL || './'}assets/textures/`
  loading = (async () => {
    const n = TEXTURE_LAYERS.length
    const dataA = new Uint8Array(size * size * 4 * n)
    const dataB = new Uint8Array(size * size * 4 * n)
    const cv = new OffscreenCanvas(size, size)
    const cx = cv.getContext('2d', { willReadFrequently: true })
    const decode = async (url) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`${url}: ${res.status}`)
      const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      return bmp
    }
    // fetch + decode everything in parallel, then copy layer by layer
    const bitmaps = await Promise.all(TEXTURE_LAYERS.map(async (name) => [await decode(`${base}${name}_a.webp`), await decode(`${base}${name}_b.webp`)]))
    const read = (bmp) => {
      cx.clearRect(0, 0, size, size)
      cx.imageSmoothingEnabled = true
      cx.imageSmoothingQuality = 'high'
      cx.drawImage(bmp, 0, 0, size, size)
      bmp.close()
      return cx.getImageData(0, 0, size, size).data
    }
    const stride = size * size * 4
    for (let l = 0; l < n; l++) {
      const a = read(bitmaps[l][0]), b = read(bitmaps[l][1])
      const o = l * stride
      for (let i = 0; i < stride; i += 4) {
        dataA[o + i] = a[i]; dataA[o + i + 1] = a[i + 1]; dataA[o + i + 2] = a[i + 2]; dataA[o + i + 3] = b[i + 2]
        dataB[o + i] = b[i]; dataB[o + i + 1] = b[i + 1]; dataB[o + i + 2] = 128; dataB[o + i + 3] = 255
      }
    }
    const make = (data) => {
      const t = new THREE.DataArrayTexture(data, size, size, n)
      t.format = THREE.RGBAFormat
      t.type = THREE.UnsignedByteType
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.magFilter = THREE.LinearFilter
      t.generateMipmaps = true
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
      t.colorSpace = THREE.NoColorSpace
      t.unpackAlignment = 4
      t.needsUpdate = true
      renderer.initTexture(t)
      return t
    }
    TEX.uTexA.value = make(dataA)
    TEX.uTexB.value = make(dataB)
  })().catch((e) => { console.warn('[textures] load failed, using flat detail', e) })
  return loading
}
