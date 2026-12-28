import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
const notices = [
  '@fontsource-variable/manrope',
  '@fontsource-variable/inter',
  'react',
  'react-dom',
  'scheduler',
  'bech32',
  'lucide-react',
  'lossless-json',
  'sage-app-sdk',
  'chia-wallet-sdk-wasm',
].map((name) => {
  const dir = 'node_modules/' + name + '/'
  const file = readdirSync(dir).find((f) => /^license(\.md|\.txt)?$/i.test(f))
  const pkg = JSON.parse(readFileSync(dir + 'package.json', 'utf8'))
  const content = file
    ? readFileSync(dir + file, 'utf8')
    : 'Apache-2.0. See the Apache License above. ' + pkg.homepage
  return name + ' ' + pkg.version + '\n\n' + content
})
writeFileSync('dist/third-party-notices.txt', notices.join('\n\n--------------------\n\n'))
