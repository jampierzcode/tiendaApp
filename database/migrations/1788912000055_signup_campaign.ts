import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * De qué campaña llegó cada negocio (2026-12-11).
 *
 * - `signup_interest`: el plan del anuncio que lo trajo (`qr`, `pedidos`, `pdv`, `ia`),
 *   tomado de `/suscripcion?plan=…`. Todos prueban el plan más completo; esto
 *   solo dice qué les interesó para medir campañas y recomendarles un plan.
 * - `signup_source` / `signup_campaign`: `utm_source` / `utm_campaign` del enlace.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('businesses', (table) => {
      table.string('signup_interest', 20).nullable()
      table.string('signup_source', 60).nullable()
      table.string('signup_campaign', 80).nullable()
    })
  }

  async down() {
    this.schema.alterTable('businesses', (table) => {
      table.dropColumn('signup_interest')
      table.dropColumn('signup_source')
      table.dropColumn('signup_campaign')
    })
  }
}
