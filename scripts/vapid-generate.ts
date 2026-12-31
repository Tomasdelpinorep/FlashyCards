/**
 * Makes the key pair that signs push notifications (VAPID), once per app:
 *   npm run vapid:generate
 * Prints the PUBLIC key only. The private key goes to a git-ignored file, to be stored as a Worker
 * secret and then deleted, so it never appears on screen. Steps: docs/decisions/notifications.md.
 * New keys later mean that everybody has to turn notifications on again.
 */
import { generateKeyPairSync } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const NAME = '.vapid-private-key'
const file = fileURLToPath(new URL(`../${NAME}`, import.meta.url))

const { d, x, y } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')]).toString('base64url')

try {
  writeFileSync(file, d!, { flag: 'wx', mode: 0o600 }) // wx: never overwrite. No newline at the end.
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
  console.error(`${NAME} already exists. Nothing was changed. Store it as a secret and delete it, or delete it to start again.`)
  process.exit(1)
}

console.log(`Public key (not secret), for VAPID_PUBLIC_KEY in wrangler.jsonc:

  ${publicKey}

The private key is in ${NAME} (git-ignored). Don't open it or paste it anywhere. Now run:

  cmd /c "npx wrangler secret put VAPID_PRIVATE_KEY < ${NAME}"
  Remove-Item ${NAME}
`)
