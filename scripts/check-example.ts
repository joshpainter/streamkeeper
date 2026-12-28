import { follow } from '../src/chain'
const id = 'tstream1yxruadr5c02n37sn392ejrvczsyfrmjv7m0ynjpgkrhhzym66n5qez4qck'
const { stream } = await follow(id)
console.log(
  'CHIP-0041 Testnet11 example',
  stream.total,
  stream.history.length,
  stream.remaining,
  stream.returned,
)
