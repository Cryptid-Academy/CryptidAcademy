import './safe' // first: it wraps every system added after it
import { isServer } from '@dcl/sdk/network'
import { initServer } from './server/server'
import { initClient } from './client/setup'
// Decentraland's Scene Feedback module starts itself on import, on the server (saves answers) and the client.
import './scene-feedback'

export function main() {
  // The same bundle runs on the server and the client; branch once, here.
  if (isServer()) {
    initServer()
    return
  }
  initClient()
}
