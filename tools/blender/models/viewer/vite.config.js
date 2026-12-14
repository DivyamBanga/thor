import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
// serves ../out and ../../../../public/assets/models so the viewer can load built GLBs
export default {
  root: here,
  server: { fs: { allow: [path.resolve(here, '../../../..')] }, host: '127.0.0.1' },
  publicDir: false,
}
