import { app } from './src/app.mjs'
import { openStore } from './src/db/store.mjs'

const port = Number(process.env.PORT || 3000)
const server = app(await openStore(), {
  serveUI: process.argv.includes('--with-ui'),
})
server.listen(port, '127.0.0.1', () => {
  console.log('Express listening at http://127.0.0.1:' + port)
})
