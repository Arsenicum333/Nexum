import vine from '@vinejs/vine'

export const createWorkspaceValidator = vine.create({
  name: vine.string().trim().minLength(1).maxLength(40),
})

export const addWorkspaceMemberValidator = vine.create({
  username: vine
    .string()
    .trim()
    .minLength(3)
    .maxLength(40)
    .regex(/^[a-zA-Z0-9_]+$/),
})
