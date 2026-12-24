import Business from '#models/business'
import Role from '#models/role'
import User from '#models/user'
import SalesAgentService from '#services/sales_agent_service'
import env from '#start/env'
import testUtils from '@adonisjs/core/services/test_utils'
import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'

/** Con una persona atendiendo, el bot no debe marcar el chat como leído. */

async function montar() {
  const rol = await Role.firstOrCreate({ name: 'admin' }, { name: 'admin' })
  const user = await User.create({
    name: 'Dueño',
    email: `${randomUUID()}@test.pe`,
    password: 'secreto123',
    rolId: rol.id,
    status: 'activo',
  })
  const business = await Business.create({
    uuid: randomUUID(),
    name: 'Modas',
    slug: `t-${randomUUID().slice(0, 8)}`,
    userId: user.id,
    status: 'activo',
    isPublic: true,
  } as any)
  return { user, business, base: `/api/b/${business.uuid}` }
}

test.group('WhatsApp con una persona atendiendo', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const escribir = (client: any, uuid: string, phone: string, text: string) =>
    client
      .post('/api/bot/inbound')
      .header('x-bot-key', env.get('BOT_API_KEY') ?? '')
      .json({ businessUuid: uuid, phone, text, kind: 'chat' })

  test('en pausa calla, avisa al bot que atiende una persona y queda sin leer', async ({
    client,
    assert,
  }) => {
    const { user, business, base } = await montar()
    await SalesAgentService.pausar(business.id, '51987654321', 30, 'prueba')

    const r = await escribir(client, business.uuid, '51987654321', 'hola')
    r.assertStatus(200)
    assert.isNull(r.body().reply)
    assert.isTrue(r.body().atiendePersona)

    const uno = await client.get(`${base}/whatsapp/unread`).loginAs(user)
    uno.assertStatus(200)
    assert.equal(uno.body().data.unread, 1)
    assert.equal(uno.body().data.lastContact, '987654321')

    // Otro cliente: sube el id, que es lo que hace sonar el aviso.
    await escribir(client, business.uuid, '51911111111', 'hola')
    const dos = await client.get(`${base}/whatsapp/unread`).loginAs(user)
    assert.equal(dos.body().data.unread, 2)
    assert.isAbove(dos.body().data.lastId, uno.body().data.lastId)
    assert.equal(dos.body().data.lastContact, '911111111')
  })

  test('sin pausa responde y el bot sí puede marcar leído', async ({ client, assert }) => {
    const { business } = await montar()
    business.aiAgentEnabled = false
    await business.save()
    const r = await escribir(client, business.uuid, '51987654321', 'hola')
    assert.isString(r.body().reply)
    assert.isFalse(r.body().atiendePersona)
  })
})
