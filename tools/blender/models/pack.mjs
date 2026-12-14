// glTF Transform script API replacement for `optimize`: keeps POSITION as real float32 (no quantisation node transforms,
// so meshes can be cloned / given to physics untouched), meshopt-compresses, converts textures to WebP.
// usage: node pack.mjs in.glb out.glb <maxTextureSize> <webpQuality>
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { prune, dedup, weld, reorder, quantize, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import sharp from 'sharp'
const [inp, outp, size = '2048', quality = '92'] = process.argv.slice(2)
await MeshoptEncoder.ready; await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
const doc = await io.read(inp)
await doc.transform(
  prune(), dedup(), weld(),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({ pattern: /^(TEXCOORD|JOINTS|WEIGHTS)(_\d+)?$/, quantizeTexcoord: 12, quantizeWeight: 10 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+size, +size], quality: +quality, effort: 80 }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER })
await io.write(outp, doc)
console.log('packed', outp)
