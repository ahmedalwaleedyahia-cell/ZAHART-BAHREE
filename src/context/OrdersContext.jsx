// ============================================================
// src/context/OrdersContext.jsx
// ============================================================

import { createContext, useContext, useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  createOrder,
  fetchOrders,
  fetchTodaySummary,
  subscribeToOrders,
  deleteOrder as deleteOrderService,
  updateOrderStatus as updateOrderStatusService,
  updateOrderItems as updateOrderItemsService,
} from '../services/orderService.js'
import { supabase } from '../supabase/supabase.js'
import { useAuth } from './AuthContext.jsx'
import { useSettings } from './SettingsContext.jsx'

const OrdersContext = createContext(null)

export function OrdersProvider({ children }) {
  const { profile } = useAuth()
  const { settings } = useSettings()

  const [cart, setCart] = useState([])
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [orderType, setOrderType] = useState('dine_in')
  const [discountPct, setDiscountPct] = useState(0)
  const [orderNotes, setOrderNotes] = useState('')
  const [cashGiven, setCashGiven] = useState('')

  const [orders, setOrders] = useState([])
  const [todaySummary, setTodaySummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [lastOrder, setLastOrder] = useState(null)

  const [dynamicVatRate, setDynamicVatRate] = useState(0)

  useEffect(() => {
    if (settings?.vat_rate !== undefined) {
      setDynamicVatRate(Number(settings.vat_rate))
    }
  }, [settings])

  const channelRef = useRef(null)
  const summaryTimerRef = useRef(null)
  const lastDayKeyRef = useRef(new Date().toDateString())

  // تحديث الملخص اليومي مع تأخير بسيط لتجميع التحديثات المتقاربة
  const refreshSummaryDebounced = useCallback((options = {}) => {
    if (summaryTimerRef.current) {
      clearTimeout(summaryTimerRef.current)
    }
    summaryTimerRef.current = setTimeout(() => {
      fetchTodaySummary(options).then((r) => {
        if (!r?.error && r?.data) {
          setTodaySummary(r.data)
        }
      })
    }, 500)
  }, [])

  // دالة تحميل الطلبات (تُظهر التحميل فقط عند showLoading = true)
  const loadOrders = useCallback(async (options = {}, { showLoading = true } = {}) => {
    if (showLoading) setLoading(true)

    const [ordersResult, summaryResult] = await Promise.all([
      fetchOrders({ ...options }),
      fetchTodaySummary(options),
    ])

    if (!ordersResult?.error) {
      setOrders(ordersResult?.data || [])
    } else {
      setOrders([])
    }

    if (!summaryResult?.error && summaryResult?.data) {
      setTodaySummary(summaryResult.data)
    } else {
      setTodaySummary(null)
    }

    if (showLoading) setLoading(false)
  }, [])

  useEffect(() => {
    if (profile) {
      lastDayKeyRef.current = new Date().toDateString()
      loadOrders({}, { showLoading: true })
    }
  }, [profile, loadOrders])

  // مراقبة تغير اليوم فقط (منتصف الليل) دون إعادة جلب كاملة كل دقيقة
  useEffect(() => {
    if (!profile) return

    const interval = setInterval(() => {
      const currentDayKey = new Date().toDateString()
      if (currentDayKey !== lastDayKeyRef.current) {
        lastDayKeyRef.current = currentDayKey
        loadOrders({}, { showLoading: false })
      }
    }, 60000)

    return () => clearInterval(interval)
  }, [profile, loadOrders])

  useEffect(() => {
    if (!profile) return

    channelRef.current = subscribeToOrders({
      onInsert: (newOrder) => {
        if (!newOrder?.id) return
        setOrders((prev) => {
          if (prev.some((o) => o.id === newOrder.id)) return prev
          return [newOrder, ...prev]
        })
        refreshSummaryDebounced()
      },
      onUpdate: (updatedOrder) => {
        if (!updatedOrder?.id) return
        setOrders((prev) =>
          prev.map((o) => (o.id === updatedOrder.id ? { ...o, ...updatedOrder } : o))
        )
        refreshSummaryDebounced()
      },
    })

    return () => {
      if (summaryTimerRef.current) {
        clearTimeout(summaryTimerRef.current)
      }
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current)
        channelRef.current = null
      }
    }
  }, [profile, refreshSummaryDebounced])

  const addToCart = useCallback((product) => {
    if (!product?.id) return
    setCart((prev) => {
      const existing = prev.find((c) => c.id === product.id)
      if (existing) {
        return prev.map((c) => (c.id === product.id ? { ...c, qty: c.qty + 1 } : c))
      }
      return [...prev, { ...product, qty: 1 }]
    })
  }, [])

  const removeFromCart = useCallback((productId) => {
    setCart((prev) => prev.filter((c) => c.id !== productId))
  }, [])

  const updateQty = useCallback((productId, qty) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.id !== productId))
    } else {
      setCart((prev) => prev.map((c) => (c.id === productId ? { ...c, qty } : c)))
    }
  }, [])

  const clearCart = useCallback(() => {
    setCart([])
    setDiscountPct(0)
    setOrderNotes('')
    setCashGiven('')
    setPaymentMethod('cash')
    setOrderType('dine_in')
  }, [])

  const subtotal = cart.reduce((acc, item) => acc + Number(item.price || 0) * Number(item.qty || 0), 0)
  const discountAmount = subtotal * (Number(discountPct || 0) / 100)
  const taxable = Math.max(0, subtotal - discountAmount)
  const vatAmount = dynamicVatRate > 0 ? taxable * (dynamicVatRate / 100) : 0
  const totalAmount = taxable + vatAmount
  const changeAmount = cashGiven ? Math.max(0, parseFloat(cashGiven) - totalAmount) : 0
  const cartCount = cart.reduce((acc, item) => acc + (item.qty || 0), 0)

  const processPayment = useCallback(async () => {
    if (cart.length === 0) return { error: 'Cart is empty' }
    if (processing) return { error: 'Payment already in progress' }

    const cash = parseFloat(cashGiven) || 0
    if (paymentMethod === 'cash' && cash > 0 && cash < totalAmount) {
      return { error: 'Insufficient cash received' }
    }

    setProcessing(true)

    const orderData = {
      cashierName: profile?.full_name || 'Cashier',
      paymentMethod,
      orderType,
      subtotal,
      discountPct: parseFloat(discountPct) || 0,
      discountAmount,
      vatRate: Number(dynamicVatRate || 0),
      vatAmount: Number(vatAmount || 0),
      totalAmount: Number(totalAmount || 0),
      cashGiven: paymentMethod === 'cash' ? cash : null,
      changeAmount: paymentMethod === 'cash' ? changeAmount : null,
      notes: orderNotes,
    }

    const itemsPayload = cart.map((item) => ({
      product_id: item.id,
      product_name: item.name || item.product_name || 'Item',
      product_name_ar: item.name_ar || item.product_name_ar || item.name || null,
      product_emoji: item.emoji || '🍽️',
      unit_price: Number(item.price),
      quantity: Number(item.qty),
      line_total: Number(item.price) * Number(item.qty),
      category: item.category || 'food',
    }))

    const { data, error } = await createOrder(orderData, itemsPayload)
    setProcessing(false)

    if (error) return { error }

    const completedOrder = data || {
      ...orderData,
      items: itemsPayload,
      order_items: itemsPayload,
    }

    setLastOrder(completedOrder)
    setOrders((prev) => [completedOrder, ...prev.filter((o) => o.id !== completedOrder.id)])
    refreshSummaryDebounced()

    clearCart()
    return { data: completedOrder, error: null }
  }, [
    cart,
    processing,
    paymentMethod,
    orderType,
    cashGiven,
    totalAmount,
    subtotal,
    discountPct,
    discountAmount,
    dynamicVatRate,
    vatAmount,
    changeAmount,
    orderNotes,
    profile,
    clearCart,
    refreshSummaryDebounced,
  ])

  const updateOrderStatus = useCallback(async (id, status) => {
    const res = await updateOrderStatusService(id, status)
    if (!res?.error) {
      refreshSummaryDebounced()
    }
    return res
  }, [refreshSummaryDebounced])

  const deleteOrder = useCallback(async (orderId) => {
    try {
      const res = await deleteOrderService(orderId)
      if (res.error) throw new Error(res.error)

      setOrders((prev) => prev.filter((o) => o.id !== orderId))
      refreshSummaryDebounced()
      return { success: true }
    } catch (err) {
      console.error('Delete order error:', err)
      return { success: false, error: err.message }
    }
  }, [refreshSummaryDebounced])

  const updateOrderItems = useCallback(
    async (orderId, newItems, newSubtotal, newTotal, newVatAmount = 0, newDiscountAmount = 0, extraUpdates = {}) => {
      try {
        const res = await updateOrderItemsService(
          orderId,
          newItems,
          newSubtotal,
          newTotal,
          newVatAmount,
          newDiscountAmount,
          extraUpdates
        )

        if (res.error) throw new Error(res.error)

        const fullUpdatedOrder = res.data

        setOrders((prev) => prev.map((o) => (o.id === orderId ? fullUpdatedOrder : o)))
        setLastOrder((prev) => (prev && prev.id === orderId ? fullUpdatedOrder : prev))
        refreshSummaryDebounced()

        return { data: fullUpdatedOrder, error: null }
      } catch (err) {
        console.error('Error updating order items:', err)
        return { error: err.message || 'Failed to update order items' }
      }
    },
    [refreshSummaryDebounced]
  )

  const value = useMemo(
    () => ({
      cart,
      addToCart,
      removeFromCart,
      updateQty,
      clearCart,
      paymentMethod,
      setPaymentMethod,
      orderType,
      setOrderType,
      discountPct,
      setDiscountPct,
      orderNotes,
      setOrderNotes,
      cashGiven,
      setCashGiven,
      subtotal,
      discountAmount,
      vatAmount,
      totalAmount,
      changeAmount,
      cartCount,
      orders,
      todaySummary,
      loading,
      processing,
      lastOrder,
      vatRate: dynamicVatRate,
      setVatRate: setDynamicVatRate,
      processPayment,
      reload: loadOrders,
      updateOrderStatus,
      deleteOrder,
      updateOrderItems,
    }),
    [
      cart,
      addToCart,
      removeFromCart,
      updateQty,
      clearCart,
      paymentMethod,
      setPaymentMethod,
      orderType,
      setOrderType,
      discountPct,
      setDiscountPct,
      orderNotes,
      setOrderNotes,
      cashGiven,
      setCashGiven,
      subtotal,
      discountAmount,
      vatAmount,
      totalAmount,
      changeAmount,
      cartCount,
      orders,
      todaySummary,
      loading,
      processing,
      lastOrder,
      dynamicVatRate,
      processPayment,
      loadOrders,
      updateOrderStatus,
      deleteOrder,
      updateOrderItems,
    ]
  )

  return <OrdersContext.Provider value={value}>{children}</OrdersContext.Provider>
}

export function useOrders() {
  const ctx = useContext(OrdersContext)
  if (!ctx) throw new Error('useOrders must be used inside <OrdersProvider>')
  return ctx
}