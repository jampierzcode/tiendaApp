import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Por qué el bot dejó la sesión desconectada (qr_vencido, rechazado, desvinculado,
 * otro_bot, red, inicio), para que el panel diga algo más útil que «no se pudo».
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('whatsapp_sessions', (table) => {
      table.string('reason', 20).nullable()
    })
  }

  async down() {
    this.schema.alterTable('whatsapp_sessions', (table) => table.dropColumn('reason'))
  }
}
