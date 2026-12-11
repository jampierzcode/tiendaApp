import Business from '#models/business'
import BusinessImage from '#models/business_image'
import Category from '#models/category'
import CategoryProduct from '#models/category_product'
import ModifierGroup from '#models/modifier_group'
import ModifierOption from '#models/modifier_option'
import Plan from '#models/plan'
import Product from '#models/product'
import ProductModifierGroup from '#models/product_modifier_group'
import ProductVariation from '#models/product_variation'
import type User from '#models/user'
import { PAISES, validarWhatsapp, type CodigoPais } from '#services/countries'
import type { InteresCampania } from '#services/plan_features'
import InventoryService from '#services/inventory_service'
import SlugService from '#services/slug_service'
import StorageService from '#services/storage_service'
import SubscriptionService from '#services/subscription_service'
import { findTemplate } from '#services/templates/catalog_templates'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

export const TRIAL_DAYS = 7

export type BusinessInput = {
  name: string
  business_type: 'retail' | 'restaurant'
  template?: string
  whatsapp_phone: string
  country?: CodigoPais
  city?: string
  address?: string
  schedule?: string
  description?: string
  primary_color?: string
  secondary_color?: string
  signup_interest?: InteresCampania
  signup_source?: string
  signup_campaign?: string
}

/**
 * Alta de un negocio listo para operar: activo, público, en prueba gratis de
 * 7 días y con el catálogo de arranque de su rubro.
 *
 * Todo en una transacción: o queda el negocio completo o no queda nada, para
 * que un fallo a mitad del catálogo no deje tiendas a medias.
 */
export default class OnboardingService {
  static async createBusiness(owner: User, input: BusinessInput) {
    const template = findTemplate(input.template)

    // La plantilla manda sobre el tipo: no se puede sembrar un menú en retail.
    if (input.template && !template) throw new Error('La plantilla elegida no existe')
    if (template && template.businessType !== input.business_type) {
      throw new Error('La plantilla no corresponde al tipo de negocio')
    }

    const pais: CodigoPais = input.country ?? 'PE'
    const errorTelefono = validarWhatsapp(
      pais,
      String(input.whatsapp_phone ?? '').replace(/\D/g, '')
    )
    if (errorTelefono) throw new Error(errorTelefono)

    return db.transaction(async (trx) => {
      const opts = { client: trx }

      const business = await Business.create(
        {
          uuid: randomUUID(),
          userId: owner.id,
          name: input.name,
          description: input.description ?? null,
          businessType: input.business_type,
          businessSubtype: template?.key ?? null,
          whatsappPhone: input.whatsapp_phone,
          country: pais,
          city: input.city ?? null,
          address: input.address ?? null,
          schedule: input.schedule ?? null,
          primaryColor: input.primary_color ?? '#0F172A',
          secondaryColor: input.secondary_color ?? '#F97316',
          currency: 'PEN',
          currencySymbol: 'S/',
          status: 'activo',
          isPublic: true,
          subscriptionStatus: 'trial',
          trialEndsAt: DateTime.now().plus({ days: TRIAL_DAYS }),
          signupInterest: input.signup_interest ?? null,
          signupSource: input.signup_source || null,
          signupCampaign: input.signup_campaign || null,
        },
        opts
      )

      let products = 0

      if (template) {
        const catIds = new Map<string, number>()
        const prodsByCategory = new Map<string, number[]>()

        for (const [ci, cat] of template.categories.entries()) {
          const category = await Category.create(
            {
              businessId: business.id,
              name: cat.name,
              slug: await SlugService.uniqueFor('categories', business.id, cat.name),
              sortOrder: ci,
              isActive: true,
            },
            opts
          )
          catIds.set(cat.name, category.id)
          prodsByCategory.set(cat.name, [])

          for (const [pi, item] of cat.products.entries()) {
            const sku = `${business.id}-${ci + 1}${String(pi + 1).padStart(2, '0')}`
            const product = await Product.create(
              {
                businessId: business.id,
                name: item.name,
                slug: await SlugService.uniqueFor('products', business.id, item.name),
                sku,
                description: item.description ?? null,
                price: item.price,
                cost: item.cost ?? 0,
                taxRate: PAISES[pais].impuesto.tasa,
                lowStockThreshold: 5,
                sortOrder: pi,
                stock: 0,
                status: 'activo',
                businessImageId: await OnboardingService.copiarFoto(business.id, item, trx),
              },
              opts
            )

            const variation = await ProductVariation.create(
              {
                businessId: business.id,
                productId: product.id,
                sku,
                isDefault: true,
                price: item.price,
                stock: 0,
              },
              opts
            )

            await CategoryProduct.create(
              { businessId: business.id, productId: product.id, categoryId: category.id },
              opts
            )

            // Solo retail lleva stock; un plato no se cuenta por unidades.
            if (template.businessType === 'retail' && template.initialStock) {
              await InventoryService.applyMovement({
                businessId: business.id,
                variationId: variation.id,
                type: 'inicial',
                quantity: template.initialStock,
                unitCost: item.cost ?? 0,
                note: 'Stock de ejemplo de la plantilla',
                userId: owner.id,
                trx,
              })
            }

            prodsByCategory.get(cat.name)!.push(product.id)
            products++
          }
        }

        for (const group of template.modifierGroups ?? []) {
          const mg = await ModifierGroup.create(
            { businessId: business.id, name: group.name, isActive: true },
            opts
          )
          for (const [oi, option] of group.options.entries()) {
            await ModifierOption.create(
              {
                businessId: business.id,
                modifierGroupId: mg.id,
                name: option.name,
                priceDelta: option.priceDelta ?? 0,
                isActive: true,
                sortOrder: oi,
              },
              opts
            )
          }
          for (const catName of group.appliesTo) {
            for (const productId of prodsByCategory.get(catName) ?? []) {
              await ProductModifierGroup.create(
                {
                  businessId: business.id,
                  productId,
                  modifierGroupId: mg.id,
                  minSelect: group.minSelect ?? 0,
                  maxSelect: group.maxSelect ?? group.options.length,
                  sortOrder: 0,
                },
                opts
              )
            }
          }
        }
      }

      // La prueba gratis es del plan más completo del rubro: quien ya usó la
      // cocina y el vendedor IA difícilmente baja al plan más barato.
      const planPrueba = await Plan.query({ client: trx })
        .where('is_active', true)
        .where('business_type', input.business_type)
        .orderBy('sort_order', 'desc')
        .first()
      if (planPrueba) {
        await SubscriptionService.iniciarPrueba(business, planPrueba, TRIAL_DAYS, owner.id, trx)
      }

      return { business, products }
    })
  }

  /**
   * Copia la foto de muestra de la plantilla al espacio del negocio y la
   * registra en su galería. Si el bucket falla, el plato se crea sin foto:
   * una imagen no vale una suscripción perdida.
   */
  private static async copiarFoto(
    businessId: number,
    item: { name: string; image?: string },
    trx: TransactionClientContract
  ) {
    if (!item.image) return null

    const ext = item.image.split('.').pop() ?? 'jpg'
    const key = StorageService.construirKey(businessId, item.name, ext)

    try {
      const url = await StorageService.copiar(item.image, key)
      const image = await BusinessImage.create(
        {
          businessId,
          url,
          storageKey: key,
          contentType: StorageService.contentTypePorExtension(key),
          name: item.name,
          type: 'producto',
          status: 'activo',
        },
        { client: trx }
      )
      return image.id
    } catch (error) {
      logger.warn({ err: error, image: item.image }, 'No se pudo copiar la foto de la plantilla')
      return null
    }
  }
}
