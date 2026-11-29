import { generateVAPIDKeys } from 'web-push'
import { randomBytes } from 'node:crypto'

const keys = generateVAPIDKeys()
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${keys.publicKey}`)
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`)
console.log(`CRON_SECRET=${randomBytes(32).toString('hex')}`)
