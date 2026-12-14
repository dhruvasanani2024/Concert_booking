import jwt from 'jsonwebtoken'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { rateLimit } from 'express-rate-limit'
import { requireThat } from '../errors.mjs'

const derive = promisify(scrypt)
const issuer = 'afterglow'
const audience = 'booking-api'
function secret() {
  const key = process.env.JWT_SECRET
  if (!key || key.length < 32)
    throw Error(
      'Set JWT_SECRET to at least 32 random characters in the root .env',
    )
  return key
}

export function signToken(id) {
  return jwt.sign({}, secret(), {
    algorithm: 'HS256',
    issuer,
    audience,
    subject: id,
    expiresIn: '2h',
  })
}

export function mountAuth(api, store) {
  secret()
  api.use(
    '/api/auth',
    rateLimit({
      windowMs: 60000,
      limit: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many attempts. Try again in a minute.' },
    }),
  )
  api.post(['/api/auth/register', '/api/auth/login'], async (req, res) => {
    const { email: raw, password } = req.body ?? {}
    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
    requireThat(
      email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      400,
      'Enter a valid email address.',
    )
    requireThat(
      typeof password === 'string' &&
        password.length >= 8 &&
        password.length <= 128,
      400,
      'Use 8–128 characters for your password.',
    )
    let user
    if (/\/register\/?$/i.test(req.path)) {
      const salt = randomBytes(16).toString('hex')
      const digest = await derive(password, salt, 64)
      user = await store.register(email, salt, digest)
      requireThat(user, 409, 'Email already registered. Sign in instead.')
    } else {
      user = await store.account(email)
      const digest = await derive(password, user?.salt ?? 'unknown-account', 64)
      requireThat(
        user && timingSafeEqual(digest, user.digest),
        401,
        'Email or password is incorrect.',
      )
    }
    res.json({ email, token: signToken(user.id) })
  })

  api.use('/api', (req, res, next) => {
    try {
      const token = /^Bearer (\S+)$/.exec(req.get('Authorization'))?.[1]
      const claims = jwt.verify(token, secret(), {
        algorithms: ['HS256'],
        issuer,
        audience,
      })
      requireThat(typeof claims.sub === 'string', 401, 'Invalid account')
      req.owner = claims.sub
    } catch {
      return res.status(401).json({ error: 'Sign in to continue.' })
    }
    next()
  })
}
