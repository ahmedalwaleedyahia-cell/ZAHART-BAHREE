import { supabase, TABLES, VIEWS } from '../supabase/supabase.js'

const getLocalTimezoneOffset = () => {
  const tzOffsetMinutes = -new Date().getTimezoneOffset()
  const sign = tzOffsetMinutes >= 0 ? '+' : '-'
  const absOffset = Math.abs(tzOffsetMinutes)
  const hours = String(Math.floor(absOffset / 60)).padStart(2, '0')
  const mins = String(absOffset % 60).padStart(2, '0')
  return `${sign}${hours}:${mins}`
}

const formatLocalRange = (dateFrom, dateTo) => {
  if (!dateFrom && !dateTo) return { fromIso: null, toIso: null }
  const offset = getLocalTimezoneOffset()
  const fromIso = dateFrom ? `${dateFrom}T00:00:00.000${offset}` : null
  const toIso = dateTo ? `${dateTo}T23:59:59.999${offset}` : null
  return { fromIso, toIso }
}

const getTodayLocalDateStr = () => {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const ORDER_SELECT = `
  id,
  invoice_number,
  order_number,
  cashier_id,
  cashier_name,
  payment_method,
  order_type,
  subtotal,
  discount_pct,
  discount_amount,
  vat_rate,
  vat_amount,
  total_amount,
  cash_given,
  change_amount,
  notes,
  status,
  created_at,
  order_items (
    id,
    order_id,
    product_id,
    product_name,
    product_name_ar,
    unit_price,
    quantity,
    line_total,
    category
  )
`

export async function createOrder(orderData, items) {
  const { data: { user } } = await supabase.auth.getUser()

  const formattedItems = (items || []).map(item => {
    const price = Number(item.unit_price ?? item.price ?? 0)
    const qty = Number(item.quantity ?? item.qty ?? 1)
    const total = Number(item.line_total ?? (price * qty))
    const name = item.product_name || item.name || item.product_name_ar || item.name_ar || 'صنف'
    const nameAr = item.product_name_ar || item.name_ar || name

    let cat = 'food'
    if (typeof item.category === 'string') {
      cat = item.category
    } else if (item.category && typeof item.category === 'object') {
      cat = item.category.slug || item.category.name || 'food'
    } else if (item.category_slug) {
      cat = item.category_slug
    }

    return {
      product_id: item.product_id || item.id || null,
      product_name: name,
      product_name_ar: nameAr,
      product_emoji: item.product_emoji || item.emoji || '🍽️',
      unit_price: price,
      quantity: qty,
      line_total: total,
      category: cat
    }
  })

  const insertPayload = {
    cashier_id: user?.id,
    cashier_name: orderData.cashierName || user?.user_metadata?.full_name || 'Cashier',
    payment_method: orderData.paymentMethod || 'cash',
    order_type: orderData.orderType || 'dine_in',
    subtotal: orderData.subtotal || 0,
    discount_pct: orderData.discountPct || 0,
    discount_amount: orderData.discountAmount || 0,
    vat_rate: orderData.vatRate || 0,
    vat_amount: orderData.vatAmount || 0,
    total_amount: orderData.totalAmount || 0,
    cash_given: orderData.cashGiven || null,
    change_amount: orderData.changeAmount || null,
    notes: orderData.notes || null,
    status: 'completed'
  }

  const { data: order, error: orderError } = await supabase
    .from(TABLES.ORDERS)
    .insert(insertPayload)
    .select()
    .single()

  if (orderError || !order) {
    console.error('Failed to create main order:', orderError)
    return { data: null, error: orderError?.message || 'Failed to create order record' }
  }

  const inventoryUpdates = items
    .filter(item => item.product_id)
    .map(async (item) => {
      const { data: product } = await supabase
        .from(TABLES.PRODUCTS)
        .select('category_slug, inventory_enabled, current_stock, current_weight, stock_unit, pieces_per_packet')
        .eq('id', item.product_id)
        .single()

      if (!product || !product.inventory_enabled) return

      let updatePayload = {}
      const itemQty = Number(item.quantity ?? item.qty ?? 1)

      if (product.category_slug === 'drinks') {
        const newStock = Math.max(0, (product.current_stock || 0) - itemQty)
        const pieces = product.pieces_per_packet || 1
        const newPackets = Math.floor(newStock / pieces)
        updatePayload = { current_stock: newStock, number_of_packets: newPackets }
      } else if (product.category_slug === 'desserts') {
        let deductAmount = itemQty
        if (product.stock_unit === 'kilogram') {
          deductAmount = itemQty * 1000
        } else if (product.stock_unit === 'gram') {
          deductAmount = itemQty
        }
        const currentW = Number(product.current_weight || 0)
        const newWeight = Math.max(0, currentW - deductAmount)
        updatePayload = { current_weight: newWeight }
      } else {
        const newStock = Math.max(0, (product.current_stock || 0) - itemQty)
        updatePayload = { current_stock: newStock }
      }

      await supabase
        .from(TABLES.PRODUCTS)
        .update(updatePayload)
        .eq('id', item.product_id)
    })

  await Promise.all(inventoryUpdates)

  let insertedItems = []

  if (formattedItems.length > 0) {
    const itemsToInsert = formattedItems.map(item => ({
      order_id: order.id,
      product_id: item.product_id,
      product_name: item.product_name,
      product_name_ar: item.product_name_ar,
      unit_price: item.unit_price,
      quantity: item.quantity,
      line_total: item.line_total,
      category: item.category
    }))

    const { data: insertedData, error: itemsError } = await supabase
      .from(TABLES.ORDER_ITEMS)
      .insert(itemsToInsert)
      .select()

    if (itemsError) {
      console.error('Error inserting order items:', itemsError)
    } else if (insertedData) {
      insertedItems = insertedData
    }
  }

  const finalItems = insertedItems.length > 0 ? insertedItems : formattedItems

  return {
    data: {
      ...order,
      items: finalItems,
      order_items: finalItems
    },
    error: null
  }
}

export async function fetchOrders({
  status = null,
  cashierId = null,
  dateFrom = null,
  dateTo = null,
  limit = null,
} = {}) {
  const { fromIso, toIso } = formatLocalRange(dateFrom, dateTo)

  // إذا تم تمرير limit محدد (مثل DashboardPage)، نجلبه مباشرة باستعلام واحد
  if (limit) {
    let query = supabase
      .from(TABLES.ORDERS)
      .select(ORDER_SELECT)
      .order('created_at', { ascending: false })
      .limit(Number(limit))

    if (fromIso) query = query.gte('created_at', fromIso)
    if (toIso) query = query.lte('created_at', toIso)
    if (status) query = query.eq('status', status)
    if (cashierId) query = query.eq('cashier_id', cashierId)

    const { data, error } = await query
    if (error) {
      console.error('Error fetching limited orders:', error)
      return { data: [], error: error.message }
    }

    return {
      data: (data || []).map(normalizeOrderItems),
      error: null,
    }
  }

  // جلب جميع الطلبات بدون حد أقصى على دفعات (1000 لكل دفعة)
  let allData = []
  const pageSize = 1000
  let page = 0
  let hasMore = true

  while (hasMore) {
    let query = supabase
      .from(TABLES.ORDERS)
      .select(ORDER_SELECT)
      .order('created_at', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1)

    if (fromIso) query = query.gte('created_at', fromIso)
    if (toIso) query = query.lte('created_at', toIso)
    if (status) query = query.eq('status', status)
    if (cashierId) query = query.eq('cashier_id', cashierId)

    const { data, error } = await query

    if (error) {
      console.error('Error fetching orders batch:', error)
      return { data: allData.map(normalizeOrderItems), error: error.message }
    }

    if (data && data.length > 0) {
      allData = allData.concat(data)
      if (data.length < pageSize) {
        hasMore = false
      } else {
        page++
      }
    } else {
      hasMore = false
    }
  }

  return {
    data: allData.map(normalizeOrderItems),
    error: null,
  }
}

function normalizeOrderItems(order) {
  let finalItems = []
  if (Array.isArray(order.order_items) && order.order_items.length > 0) {
    finalItems = order.order_items
  } else if (Array.isArray(order.items) && order.items.length > 0) {
    finalItems = order.items
  } else if (typeof order.items === 'string') {
    try { finalItems = JSON.parse(order.items) } catch { finalItems = [] }
  }

  return {
    ...order,
    items: finalItems,
    order_items: finalItems,
  }
}

export async function updateOrderItems(orderId, newItems, subtotal, totalAmount, vatAmount, discountAmount, extraUpdates = {}) {
  const { data: oldOrder, error: fetchError } = await supabase
    .from(TABLES.ORDERS)
    .select(ORDER_SELECT)
    .eq('id', orderId)
    .single()

  if (fetchError || !oldOrder) {
    return { data: null, error: fetchError?.message || 'Order not found' }
  }

  const existingItems = oldOrder.order_items || []

  for (const newItem of newItems) {
    if (!newItem.product_id) continue

    const matchedOld = existingItems.find(o => String(o.product_id) === String(newItem.product_id))
    const oldQty = matchedOld ? Number(matchedOld.quantity || 0) : 0
    const newQty = Number(newItem.quantity || 0)
    const qtyDiff = newQty - oldQty

    if (qtyDiff !== 0) {
      const { data: product } = await supabase
        .from(TABLES.PRODUCTS)
        .select('category_slug, inventory_enabled, current_stock, current_weight, stock_unit, pieces_per_packet')
        .eq('id', newItem.product_id)
        .single()

      if (product && product.inventory_enabled) {
        let updatePayload = {}
        if (product.category_slug === 'drinks') {
          const newStock = Math.max(0, (product.current_stock || 0) - qtyDiff)
          const pieces = product.pieces_per_packet || 1
          const newPackets = Math.floor(newStock / pieces)
          updatePayload = { current_stock: newStock, number_of_packets: newPackets }
        } else if (product.category_slug === 'desserts') {
          let diffAmount = qtyDiff
          if (product.stock_unit === 'kilogram') {
            diffAmount = qtyDiff * 1000
          } else if (product.stock_unit === 'gram') {
            diffAmount = qtyDiff
          }
          const currentW = Number(product.current_weight || 0)
          const newWeight = Math.max(0, currentW - diffAmount)
          updatePayload = { current_weight: newWeight }
        } else {
          const newStock = Math.max(0, (product.current_stock || 0) - qtyDiff)
          updatePayload = { current_stock: newStock }
        }

        await supabase
          .from(TABLES.PRODUCTS)
          .update(updatePayload)
          .eq('id', newItem.product_id)
      }
    }
  }

  for (const oldItem of existingItems) {
    if (!oldItem.product_id) continue
    const stillExists = newItems.some(n => String(n.product_id) === String(oldItem.product_id))
    if (!stillExists) {
      const oldQty = Number(oldItem.quantity || 0)
      if (oldQty > 0) {
        const { data: product } = await supabase
          .from(TABLES.PRODUCTS)
          .select('category_slug, inventory_enabled, current_stock, current_weight, stock_unit, pieces_per_packet')
          .eq('id', oldItem.product_id)
          .single()

        if (product && product.inventory_enabled) {
          let updatePayload = {}
          if (product.category_slug === 'drinks') {
            const newStock = (product.current_stock || 0) + oldQty
            const pieces = product.pieces_per_packet || 1
            const newPackets = Math.floor(newStock / pieces)
            updatePayload = { current_stock: newStock, number_of_packets: newPackets }
          } else if (product.category_slug === 'desserts') {
            let addAmount = oldQty
            if (product.stock_unit === 'kilogram') {
              addAmount = oldQty * 1000
            } else if (product.stock_unit === 'gram') {
              addAmount = oldQty
            }
            const currentW = Number(product.current_weight || 0)
            const newWeight = currentW + addAmount
            updatePayload = { current_weight: newWeight }
          } else {
            const newStock = (product.current_stock || 0) + oldQty
            updatePayload = { current_stock: newStock }
          }

          await supabase
            .from(TABLES.PRODUCTS)
            .update(updatePayload)
            .eq('id', oldItem.product_id)
        }
      }
    }
  }

  const orderUpdatePayload = {
    subtotal: subtotal,
    total_amount: totalAmount,
    vat_amount: vatAmount,
    discount_amount: discountAmount,
    updated_at: new Date().toISOString(),
    ...extraUpdates
  }

  const { data: updatedOrder, error: updateError } = await supabase
    .from(TABLES.ORDERS)
    .update(orderUpdatePayload)
    .eq('id', orderId)
    .select()
    .single()

  if (updateError) {
    return { data: null, error: updateError.message }
  }

  await supabase.from(TABLES.ORDER_ITEMS).delete().eq('order_id', orderId)

  const itemsToInsert = newItems.map(item => ({
    order_id: orderId,
    product_id: item.product_id || null,
    product_name: item.product_name || item.name || 'صنف',
    product_name_ar: item.product_name_ar || item.name || 'صنف',
    unit_price: Number(item.unit_price || item.price || 0),
    quantity: Number(item.quantity || 1),
    line_total: Number(item.line_total || item.total_price || 0),
    category: item.category || 'food'
  }))

  const { data: insertedItems, error: itemsError } = await supabase
    .from(TABLES.ORDER_ITEMS)
    .insert(itemsToInsert)
    .select()

  if (itemsError) {
    return { data: null, error: itemsError.message }
  }

  return {
    data: {
      ...updatedOrder,
      items: insertedItems,
      order_items: insertedItems
    },
    error: null
  }
}

export async function updateOrderStatus(id, status) {
  const { data, error } = await supabase
    .from(TABLES.ORDERS)
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, status, updated_at')
    .single()

  if (error) return { data: null, error: error.message }
  return { data, error: null }
}

export async function fetchDailySales(days = 7, { dateFrom = null, dateTo = null } = {}) {
  let query = supabase.from(VIEWS.DAILY_SALES).select('sale_date, total_revenue, revenue, order_count')

  if (dateFrom && dateTo) {
    query = query.gte('sale_date', dateFrom).lte('sale_date', dateTo)
  } else {
    const fromDate = new Date()
    fromDate.setDate(fromDate.getDate() - days)
    const year = fromDate.getFullYear()
    const month = String(fromDate.getMonth() + 1).padStart(2, '0')
    const day = String(fromDate.getDate()).padStart(2, '0')
    query = query.gte('sale_date', `${year}-${month}-${day}`)
  }

  const { data, error } = await query.order('sale_date', { ascending: true })

  if (error) return { data: [], error: error.message }
  return { data, error: null }
}

export async function fetchTodaySummary({ dateFrom = null, dateTo = null } = {}) {
  const todayStr = getTodayLocalDateStr()
  const { fromIso, toIso } = formatLocalRange(
    dateFrom || todayStr,
    dateTo || todayStr
  )

  let query = supabase
    .from(TABLES.ORDERS)
    .select('total_amount, vat_amount, status')
    .eq('status', 'completed')

  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)

  const { data, error } = await query

  if (error) return { data: null, error: error.message }

  const count = data?.length || 0
  const totalRev = data?.reduce((acc, o) => acc + Number(o.total_amount || 0), 0) || 0
  const totalVat = data?.reduce((acc, o) => acc + Number(o.vat_amount || 0), 0) || 0

  return {
    data: {
      order_count: count,
      total_revenue: totalRev,
      totalSales: totalRev,
      ordersCount: count,
      avg_order_value: count > 0 ? totalRev / count : 0,
      total_vat: totalVat
    },
    error: null
  }
}

export async function fetchYearSummary({ dateFrom = null, dateTo = null } = {}) {
  const now = new Date()
  const yearStart = dateFrom || `${now.getFullYear()}-01-01`
  const yearEnd = dateTo || `${now.getFullYear()}-12-31`
  const { fromIso, toIso } = formatLocalRange(yearStart, yearEnd)

  let query = supabase
    .from(TABLES.ORDERS)
    .select('total_amount, vat_amount, subtotal, discount_amount')
    .eq('status', 'completed')

  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)

  const { data, error } = await query

  if (error) return { data: null, error: error.message }

  const summary = (data || []).reduce(
    (acc, order) => {
      acc.totalRevenue += Number(order.total_amount || 0)
      acc.totalVat += Number(order.vat_amount || 0)
      acc.totalDiscount += Number(order.discount_amount || 0)
      acc.totalSubtotal += Number(order.subtotal || 0)
      return acc
    },
    { totalRevenue: 0, totalVat: 0, totalDiscount: 0, totalSubtotal: 0, orderCount: data.length }
  )

  return { data: summary, error: null }
}

export async function fetchBestSellers(limit = 5, { dateFrom = null, dateTo = null } = {}) {
  const { fromIso, toIso } = formatLocalRange(dateFrom, dateTo)

  let query = supabase
    .from(TABLES.ORDER_ITEMS)
    .select('product_name, quantity, orders!inner(status, created_at)')
    .eq('orders.status', 'completed')

  if (fromIso) query = query.gte('orders.created_at', fromIso)
  if (toIso) query = query.lte('orders.created_at', toIso)

  const { data, error } = await query

  if (error) return { data: [], error: error.message }

  const aggregation = {}
    ; (data || []).forEach(item => {
      aggregation[item.product_name] = (aggregation[item.product_name] || 0) + Number(item.quantity || 0)
    })

  const sorted = Object.entries(aggregation)
    .map(([product_name, total_qty]) => ({ product_name, total_qty }))
    .sort((a, b) => b.total_qty - a.total_qty)
    .slice(0, limit)

  return { data: sorted, error: null }
}

export async function fetchHourlySales({ dateFrom = null, dateTo = null } = {}) {
  let query = supabase
    .from(TABLES.ORDERS)
    .select('created_at, total_amount')
    .eq('status', 'completed')

  const { fromIso, toIso } = formatLocalRange(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)

  const { data, error } = await query
  if (error) return { data: [], error: error.message }

  const buckets = Array(24).fill(0)
    ; (data || []).forEach(o => {
      const hour = new Date(o.created_at).getHours()
      buckets[hour] += Number(o.total_amount || 0)
    })

  const formatHour = (h) => {
    const suffix = h >= 12 ? 'pm' : 'am'
    const hour12 = h % 12 || 12
    return `${hour12}${suffix}`
  }

  return {
    data: buckets.map((total, hour) => ({
      label: formatHour(hour),
      revenue: total,
    })),
    error: null,
  }
}

export async function fetchCategoryBreakdown({ dateFrom = null, dateTo = null } = {}) {
  let query = supabase
    .from(TABLES.ORDER_ITEMS)
    .select(`
      line_total,
      quantity,
      products ( category_slug ),
      orders!inner(status, created_at)
    `)
    .eq('orders.status', 'completed')

  const { fromIso, toIso } = formatLocalRange(dateFrom, dateTo)
  if (fromIso) query = query.gte('orders.created_at', fromIso)
  if (toIso) query = query.lte('orders.created_at', toIso)

  const { data, error } = await query
  if (error) return { data: [], error: error.message }

  const agg = {}
    ; (data || []).forEach(item => {
      const slug = item.products?.category_slug || 'uncategorized'
      if (!agg[slug]) {
        agg[slug] = { revenue: 0, qty: 0 }
      }
      agg[slug].revenue += Number(item.line_total || 0)
      agg[slug].qty += Number(item.quantity || 0)
    })

  return {
    data: Object.entries(agg).map(([category, v]) => ({
      category,
      ...v
    })),
    error: null,
  }
}

export async function deleteOrder(id) {
  await supabase.from(TABLES.ORDER_ITEMS).delete().eq('order_id', id)
  const { data, error } = await supabase.from(TABLES.ORDERS).delete().eq('id', id)
  if (error) return { data: null, error: error.message }
  return { data, error: null }
}

export function subscribeToOrders({ onInsert, onUpdate } = {}) {
  const channelName = 'orders-changes-channel'
  return supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: TABLES.ORDERS },
      (payload) => {
        onInsert?.(payload.new)
      }
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: TABLES.ORDERS },
      (payload) => {
        onUpdate?.(payload.new)
      }
    )
    .subscribe()
}