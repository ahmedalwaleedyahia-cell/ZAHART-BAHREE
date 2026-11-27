import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react'
import {
  fetchProducts,
  fetchCategories,
  fetchProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  toggleProductAvailability,
  subscribeToProducts,
  uploadProductImage,
} from '../services/productService.js'

const ProductsContext = createContext(null)
const CACHE_KEY = 'bahree_products_cache_v1'
const CACHE_TTL_MS = 10 * 60 * 1000

function readProductsCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || Date.now() - parsed.ts > CACHE_TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

function writeProductsCache(products, categories) {
  try {
    sessionStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ ts: Date.now(), products, categories })
    )
  } catch { }
}

function clearProductsCache() {
  try {
    sessionStorage.removeItem(CACHE_KEY)
  } catch { }
}

export function ProductsProvider({ children }) {
  const cached = readProductsCache()

  const [products, setProducts] = useState(cached?.products || [])
  const [categories, setCategories] = useState(cached?.categories || [])
  const [loading, setLoading] = useState(!cached)
  const [error, setError] = useState(null)
  const channelRef = useRef(null)

  const loadAll = useCallback(async ({ force = false } = {}) => {
    if (!force) {
      const existing = readProductsCache()
      if (existing) {
        setProducts(existing.products || [])
        setCategories(existing.categories || [])
        setError(null)
        setLoading(false)
        return
      }
    }

    setLoading(true)
    setError(null)

    const [prodResult, catResult] = await Promise.all([
      fetchProducts(),
      fetchCategories(),
    ])

    let nextProducts = []
    let nextCategories = []

    if (prodResult.error) {
      setError(prodResult.error)
      console.error('Products load error:', prodResult.error)
    } else {
      nextProducts = prodResult.data || []
      setProducts(nextProducts)
    }

    if (catResult.error) {
      console.error('Categories load error:', catResult.error)
    } else {
      nextCategories = catResult.data || []
      setCategories(nextCategories)
    }

    if (!prodResult.error && !catResult.error) {
      writeProductsCache(nextProducts, nextCategories)
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    loadAll({ force: false })
  }, [loadAll])

  useEffect(() => {
    channelRef.current = subscribeToProducts({
      onInsert: async (raw) => {
        if (!raw?.id) return
        const { data } = await fetchProduct(raw.id)
        if (!data) return
        setProducts((prev) => {
          if (prev.some((p) => p.id === data.id)) return prev
          const updated = [...prev, data].sort(
            (a, b) =>
              (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
              a.name.localeCompare(b.name)
          )
          return updated
        })
        clearProductsCache()
      },
      onUpdate: async (raw) => {
        if (!raw?.id) return
        setProducts((prev) => {
          const exists = prev.find((p) => p.id === raw.id)
          if (!exists) return prev
          return prev.map((p) => (p.id === raw.id ? { ...p, ...raw } : p))
        })
        clearProductsCache()
      },
      onDelete: (raw) => {
        if (!raw?.id) return
        setProducts((prev) => prev.filter((p) => p.id !== raw.id))
        clearProductsCache()
      },
    })

    return () => {
      channelRef.current?.unsubscribe()
    }
  }, [])

  const addProduct = useCallback(async (productData) => {
    const { data, error } = await createProduct(productData)
    if (error) return { data: null, error }
    clearProductsCache()
    return { data, error: null }
  }, [])

  const editProduct = useCallback(async (id, updates) => {
    const { data, error } = await updateProduct(id, updates)
    if (error) return { data: null, error }
    if (data) {
      setProducts((prev) => prev.map((p) => (p.id === id ? data : p)))
      clearProductsCache()
    }
    return { data, error: null }
  }, [])

  const removeProduct = useCallback(async (id) => {
    const { error } = await deleteProduct(id)
    if (error) return { error }
    setProducts((prev) => prev.filter((p) => p.id !== id))
    clearProductsCache()
    return { error: null }
  }, [])

  const toggleAvailability = useCallback(async (id, isAvailable) => {
    const { data, error } = await toggleProductAvailability(id, isAvailable)
    if (error) return { error }
    if (data) {
      setProducts((prev) => prev.map((p) => (p.id === id ? data : p)))
      clearProductsCache()
    }
    return { error: null }
  }, [])

  const uploadImage = useCallback((file, productId) => {
    return uploadProductImage(file, productId)
  }, [])

  const availableProducts = products.filter((p) => p.is_available)

  const getByCategory = useCallback(
    (slug) => {
      if (!slug || slug === 'all') return products
      return products.filter((p) => p.category_slug === slug)
    },
    [products]
  )

  const forceReload = useCallback(() => loadAll({ force: true }), [loadAll])

  const value = {
    products,
    availableProducts,
    categories,
    loading,
    error,
    addProduct,
    editProduct,
    removeProduct,
    toggleAvailability,
    uploadImage,
    getByCategory,
    reload: forceReload,
  }

  return <ProductsContext.Provider value={value}>{children}</ProductsContext.Provider>
}

export function useProducts() {
  const ctx = useContext(ProductsContext)
  if (!ctx) throw new Error('useProducts must be used inside <ProductsProvider>')
  return ctx
}