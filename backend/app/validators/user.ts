import vine from '@vinejs/vine'

/**
 * Shared rules for email and password.
 */
const email = () => vine.string().email().maxLength(254)
const password = () => vine.string().minLength(8).maxLength(32)

/**
 * Validator to use when performing self-signup
 */
export const signupValidator = vine.create({
  firstName: vine.string().trim().minLength(1).maxLength(40),
  lastName: vine.string().trim().minLength(1).maxLength(40),
  username: vine
    .string()
    .minLength(3)
    .maxLength(40)
    .regex(/^[a-zA-Z0-9_]+$/)
    .unique({ table: 'users', column: 'username' }),
  email: email().unique({ table: 'users', column: 'email' }),
  password: password(),
  passwordConfirmation: password().sameAs('password'),
})

/**
 * Validator to use before validating user credentials
 * during login
 */
export const loginValidator = vine.create({
  email: email(),
  password: vine.string(),
})

export const statusValidator = vine.create({
  status: vine.enum(['ONLINE', 'OFFLINE', 'DND']),
})

export const notificationSettingsValidator = vine.create({
  mode: vine.enum(['all', 'mentions', 'off']),
})

export const updateProfileValidator = vine.create({
  firstName: vine.string().trim().minLength(1).maxLength(40),
  lastName: vine.string().trim().minLength(1).maxLength(40),
  displayName: vine.string().trim().maxLength(40).optional(),
  username: vine
    .string()
    .trim()
    .minLength(3)
    .maxLength(40)
    .regex(/^[a-zA-Z0-9_]+$/),
  email: email(),
})
