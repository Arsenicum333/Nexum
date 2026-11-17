import UserTransformer from '#transformers/user_transformer'
import presence from '#services/presence'
import { statusValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'

export default class ProfileController {
  async show({ auth, serialize }: HttpContext) {
    return serialize(UserTransformer.transform(auth.getUserOrFail()))
  }

  async updateStatus({ auth, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { status } = await request.validateUsing(statusValidator)

    await presence.setStatus(String(user.id), status)
    return serialize({ status })
  }
}
