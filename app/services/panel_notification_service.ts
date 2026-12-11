import Notification from '#models/notification'
import type Business from '#models/business'
import type Order from '#models/order'
import PushService from '#services/push_service'
import PdvPushService from '#services/pdv_push_service'
import logger from '@adonisjs/core/services/logger'

export default class PanelNotificationService {
  /**
   * Aviso de «pedido nuevo» para el panel. Nunca debe tumbar el pedido del
   * cliente: si falla, se registra y se sigue.
   */
  static async pedidoNuevo(business: Business, order: Order) {
    try {
      const total = Number(order.total).toFixed(2)
      await Notification.create({
        businessId: business.id,
        type: 'pedido',
        orderId: order.id,
        title: `Pedido nuevo ${order.code}`,
        body: `${order.customerName} · ${business.currencySymbol ?? 'S/'} ${total}`,
      })
      await PushService.enviar(business.userId, {
        title: `Pedido nuevo ${order.code}`,
        body: `${order.customerName} · ${business.currencySymbol ?? 'S/'} ${total}`,
        url: `/b/${business.uuid}/orders?pedido=${order.id}`,
        tag: `pedido-${order.id}`,
      })
      await PdvPushService.pedidoWeb(business, order)
    } catch (error) {
      logger.error({ err: error }, 'No se pudo crear la notificación del pedido')
    }
  }

  /** Aviso de «mensaje nuevo» de un cliente en un pedido. */
  static async mensajeNuevo(business: Business, order: Order, texto: string) {
    try {
      await Notification.create({
        businessId: business.id,
        type: 'mensaje',
        orderId: order.id,
        title: `Mensaje de ${order.customerName} · ${order.code}`,
        body: texto.slice(0, 120),
      })
      await PushService.enviar(business.userId, {
        title: `Mensaje de ${order.customerName} · ${order.code}`,
        body: texto.slice(0, 120),
        url: `/b/${business.uuid}/orders?pedido=${order.id}&chat=1`,
        tag: `mensaje-${order.id}`,
      })
    } catch (error) {
      logger.error({ err: error }, 'No se pudo crear la notificación del mensaje')
    }
  }

  /**
   * El número de WhatsApp del negocio se cayó y el bot no logró recuperarlo solo:
   * sin esto el dueño se entera cuando sus clientes le reclaman.
   */
  static async whatsappDesconectado(business: Business, reason: string | null) {
    const causa: Record<string, string> = {
      desvinculado: 'Se cerró la sesión desde el celular. Vuelve a escanear el QR.',
      otro_bot: 'Otra conexión tomó este número. Entra a reconectarlo.',
      rechazado: 'WhatsApp rechazó la conexión. Entra a reconectarlo.',
    }
    const title = 'WhatsApp desconectado'
    const body =
      causa[reason ?? ''] ??
      'El asistente no está respondiendo a tus clientes. Entra a reconectarlo.'
    try {
      await Notification.create({ businessId: business.id, type: 'whatsapp', title, body })
      await PushService.enviar(business.userId, {
        title,
        body,
        url: `/b/${business.uuid}/whatsapp`,
        tag: 'whatsapp-desconectado',
      })
    } catch (error) {
      logger.error({ err: error }, 'No se pudo crear el aviso de WhatsApp desconectado')
    }
  }
}
