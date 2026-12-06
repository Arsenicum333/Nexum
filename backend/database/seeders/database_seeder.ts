import db from '@adonisjs/lucid/services/db'
import User from '#models/user'

const seedUsers = [
  {
    firstName: 'Demo',
    lastName: 'User',
    username: 'demo',
    email: 'demo@example.com',
    password: 'password123',
  },
  {
    firstName: 'Alex',
    lastName: 'Morgan',
    username: 'alex',
    email: 'alex@example.com',
    password: 'password123',
  },
  {
    firstName: 'Mariya',
    lastName: 'Stone',
    username: 'mariya',
    email: 'mariya@example.com',
    password: 'password123',
  },
]

const seedChannels = [
  { name: 'general', type: 'PUBLIC' as const },
  { name: 'random', type: 'PUBLIC' as const },
  { name: 'developers', type: 'PRIVATE' as const },
]

export default class DatabaseSeeder {
  async run() {
    const users = new Map<string, User>()
    for (const data of seedUsers) {
      let user = await User.findBy('username', data.username)
      if (!user) {
        user = await User.create({
          firstName: data.firstName,
          lastName: data.lastName,
          displayName: `${data.firstName} ${data.lastName}`,
          username: data.username,
          email: data.email,
          passwordHash: data.password,
        })
      }
      users.set(data.username, user)
    }

    const owner = users.get('demo')!
    const alex = users.get('alex')!
    const mariya = users.get('mariya')!

    let workspace = await db.from('workspaces').where('name', 'Nexum').first()
    if (!workspace) {
      const [createdWorkspace] = await db
        .insertQuery()
        .table('workspaces')
        .insert({ name: 'Nexum', owner_id: owner.id })
        .returning(['id', 'name'])
      workspace = createdWorkspace
    }

    for (const user of [owner, alex, mariya]) {
      await db
        .insertQuery()
        .table('workspace_members')
        .insert({
          workspace_id: workspace.id,
          user_id: user.id,
          role: String(user.id) === String(owner.id) ? 'OWNER' : 'MEMBER',
        })
        .onConflict(['workspace_id', 'user_id'])
        .ignore()
    }

    await db.from('channels').whereNull('workspace_id').update({ workspace_id: workspace.id })

    for (const data of seedChannels) {
      let channel = await db
        .from('channels')
        .where('name', data.name)
        .where((query) => {
          query.where('workspace_id', workspace.id).orWhereNull('workspace_id')
        })
        .whereNull('deleted_at')
        .first()
      if (!channel) {
        const [createdChannel] = await db
          .insertQuery()
          .table('channels')
          .insert({
            name: data.name,
            channel_type: data.type,
            workspace_id: workspace.id,
            owner_id: owner.id,
            last_activity_at: new Date(),
          })
          .returning(['id', 'name'])
        channel = createdChannel
      } else if (!channel.workspace_id) {
        await db.from('channels').where('id', channel.id).update({ workspace_id: workspace.id })
        channel.workspace_id = workspace.id
      }

      const members = data.name === 'developers' ? [owner, mariya] : [owner, alex, mariya]
      for (const user of members) {
        await db
          .insertQuery()
          .table('channel_members')
          .insert({
            channel_id: channel.id,
            user_id: user.id,
            role: String(user.id) === String(owner.id) ? 'OWNER' : 'MEMBER',
            membership_status: 'ACTIVE',
            joined_at: new Date(),
          })
          .onConflict(['channel_id', 'user_id'])
          .merge({ membership_status: 'ACTIVE', left_at: null })
      }

      const messages =
        data.name === 'general'
          ? [
              { author: owner, content: 'Welcome to Nexum! @alex say hello.' },
              {
                author: alex,
                content: 'Hi everyone, the database seed is working.',
              },
              {
                author: mariya,
                content: 'The channel is ready for development.',
              },
            ]
          : data.name === 'random'
            ? [{ author: alex, content: 'Random thoughts belong here.' }]
            : [
                {
                  author: mariya,
                  content: 'Private developer channel is ready.',
                },
              ]

      if (data.name === 'random') {
        await this.seedHistory(String(channel.id), [owner, alex, mariya])
      }

      for (const message of messages) {
        const existingMessage = await db
          .from('messages')
          .where('channel_id', channel.id)
          .where('author_id', String(message.author.id))
          .where('content', message.content)
          .first()
        if (existingMessage) continue

        const [createdMessage] = await db
          .insertQuery()
          .table('messages')
          .insert({
            channel_id: channel.id,
            author_id: message.author.id,
            content: message.content,
            created_at: new Date(),
          })
          .returning(['id'])

        const mentionedUsername = message.content.match(/@([a-zA-Z0-9_]+)/)?.[1]
        if (mentionedUsername) {
          const mentionedUser = users.get(mentionedUsername.toLowerCase())
          if (mentionedUser) {
            await db
              .insertQuery()
              .table('message_mentions')
              .insert({
                message_id: createdMessage.id,
                mentioned_user_id: mentionedUser.id,
              })
              .onConflict(['message_id', 'mentioned_user_id'])
              .ignore()
          }
        }
      }
    }
  }

  private async seedHistory(channelId: string, authors: User[]) {
    const existing = await db
      .from('messages')
      .where('channel_id', channelId)
      .count('* as total')
      .first()
    if (Number(existing?.total || 0) >= HISTORY_SIZE) return

    const [demo, alex] = authors
    const firstDay = new Date()
    firstDay.setHours(9, 0, 0, 0)
    firstDay.setDate(firstDay.getDate() - HISTORY_DAYS)

    const perDay = Math.ceil(HISTORY_SIZE / HISTORY_DAYS)
    const rows = Array.from({ length: HISTORY_SIZE }, (_, index) => {
      const createdAt = new Date(firstDay)
      createdAt.setDate(firstDay.getDate() + Math.floor(index / perDay))
      createdAt.setMinutes((index % perDay) * 25 + ((index * 7) % 11))

      let content = historyPhrases[index % historyPhrases.length]
      let mentioned: User | null = null
      if (index % 15 === 7) {
        content = `@demo ${content}`
        mentioned = demo
      } else if (index % 23 === 11) {
        content = `@alex ${content}`
        mentioned = alex
      }

      // Not strictly alternating, so it reads like a conversation
      let author = authors[(index + Math.floor(index / 4)) % authors.length]
      if (mentioned && author === mentioned) {
        author = authors[(authors.indexOf(author) + 1) % authors.length]
      }
      return {
        row: {
          channel_id: channelId,
          author_id: author.id,
          content,
          created_at: createdAt,
        },
        mentioned,
      }
    })

    const created = await db
      .insertQuery()
      .table('messages')
      .insert(rows.map((item) => item.row))
      .returning(['id'])

    const mentions = rows.flatMap((item, index) =>
      item.mentioned
        ? [
            {
              message_id: created[index].id,
              mentioned_user_id: item.mentioned.id,
              mentioned_as: item.mentioned.username,
            },
          ]
        : []
    )
    if (mentions.length) {
      await db.insertQuery().table('message_mentions').insert(mentions)
    }

    const lastId = created[created.length - 1].id
    await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where((query) => {
        query.whereNull('last_read_message_id').orWhere('last_read_message_id', '<', lastId)
      })
      .update({ last_read_message_id: lastId })
    await db.from('channels').where('id', channelId).update({ last_activity_at: new Date() })
  }
}

const HISTORY_SIZE = 200
const HISTORY_DAYS = 9

const historyPhrases = [
  'Morning! Anyone around?',
  'Just pushed the fix for the login redirect.',
  'Coffee first, code later.',
  'Did anyone try the new build on mobile?',
  'The scroll feels much smoother now.',
  'I will review the pull request after lunch.',
  'Can we move the standup to 10:30?',
  'Sure, works for me.',
  'Found a typo on the welcome page.',
  'Fixed, thanks for noticing.',
  'Who broke the staging database? Just kidding, it was me.',
  'Reminder: demo on Friday.',
  'Should private channels show a lock icon?',
  'Yes, that would help a lot.',
  'The typing indicator is surprisingly fun to watch.',
  'Lunch break, back in 30 minutes.',
  'Does /kick need three votes or two?',
  'Three, and the owner can ban right away.',
  'I like the new orange theme.',
  'Can someone check the notification settings page?',
  'Looks good on my side.',
  'Merged. Thanks everyone!',
  'Weekend plans? I am finally fixing my bike.',
  'Anyone has a good playlist for focus?',
  'Lo-fi beats, always.',
  'The migration ran without errors.',
  'Remember to run the seeder after migrating.',
  'Testing mentions in this channel.',
  'Offline mode works as expected.',
  'The badge counter updated instantly.',
  'Good night, see you tomorrow.',
  'Back online, what did I miss?',
  'Mostly bug reports and memes.',
  'I will write the documentation section today.',
  'Screenshots are in the shared folder.',
  'Great job on the infinite scroll!',
  'Do we cache messages when switching channels?',
  'Yes, the loaded history stays in memory.',
  'Ship it!',
  'One more test and I am done for today.',
]
