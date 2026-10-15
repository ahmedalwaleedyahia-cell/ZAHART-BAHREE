// ============================================================
// src/pages/PosPage.jsx
// ============================================================

import { useProducts } from '../context/ProductsContext'
import { useOrders } from '../context/OrdersContext'
import { useSettings } from '../context/SettingsContext'
import { useState, useMemo, useRef, useCallback } from 'react'
import { fmtNum } from '../utils/format.js'
import Modal from '../components/ui/Modal'
import ReceiptPreview from '../components/ui/ReceiptPreview.jsx'
import KitchenReceipt from '../components/ui/KitchenReceipt.jsx'
import Skeleton from '../components/ui/Skeleton.jsx'
import { getCategoryIcon } from '../utils/categoryIcon.js'
import {
    UtensilsCrossed,
    ShoppingCart,
    Printer,
    Banknote,
    CreditCard,
    Search,
    Layers,
    Utensils,
    Clock,
    ShoppingBag,
    Truck,
    Package,
    Scale,
    AlertCircle,
    AlertTriangle
} from 'lucide-react'

export default function PosPage({ showToast }) {
    const { availableProducts = [], categories = [], loading } = useProducts()
    const {
        cart = [], addToCart, removeFromCart, updateQty, clearCart,
        paymentMethod, setPaymentMethod,
        orderType, setOrderType,
        discountPct, setDiscountPct,
        orderNotes, setOrderNotes,
        cashGiven, setCashGiven,
        subtotal = 0, discountAmount = 0, vatAmount = 0, totalAmount = 0, changeAmount = 0, cartCount = 0,
        processing, lastOrder, processPayment,
    } = useOrders()

    const { settings } = useSettings()
    const vatRate = settings?.vat_rate !== undefined ? Number(settings.vat_rate) : 0;

    const [search, setSearch] = useState('')
    const [selectedCat, setSelectedCat] = useState('all')
    const [successModal, setSuccessModal] = useState(false)
    const [receiptModal, setReceiptModal] = useState(false)
    const [failedImages, setFailedImages] = useState({})

    // خانات الاختيار المباشرة للطباعة
    const [printCustomer, setPrintCustomer] = useState(true)
    const [printKitchen, setPrintKitchen] = useState(true)

    const receiptRef = useRef(null)
    const receiptNum = (lastOrder?.invoice_number || lastOrder?.order_number || lastOrder?.id?.slice(0, 8) || '1').toString().replace(/^#?/, '')

    // دالة الطباعة المباشرة عبر السيستم بدون نوافذ معاينة كروم (تعتمد على --kiosk-printing)
    const handleSystemPrint = () => {
        const printContent = receiptRef.current;
        if (!printContent) return;

        const printWindow = window.open('', '_blank', 'width=400,height=600');
        if (!printWindow) {
            showToast?.('Please allow popups for printing', 'error');
            return;
        }

        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
                <head>
                    <title>Print Receipt-${receiptNum}</title>
                    <style>
                        @page {
                            size: 80mm auto;
                            margin: 0;
                        }
                        body {
                            margin: 0;
                            padding: 0;
                            font-family: 'Outfit', 'Courier New', monospace;
                            background: #fff;
                            color: #000;
                        }
                        .page-break {
                            break-after: page;
                            page-break-after: always;
                        }
                    </style>
                </head>
                <body>
                    ${printContent.innerHTML}
                    <script>
                        window.onload = function() {
                            window.print();
                            window.close();
                        };
                    </script>
                </body>
            </html>
        `);
        printWindow.document.close();
    };

    const filtered = useMemo(() => {
        if (!Array.isArray(availableProducts)) return []
        const q = search.trim().toLowerCase()

        return availableProducts.filter(p =>
            (selectedCat === 'all' || p.category_slug === selectedCat) &&
            (
                !q ||
                String(p.name || '').toLowerCase().includes(q) ||
                String(p.name_ar || '').includes(q)
            )
        )
    }, [availableProducts, selectedCat, search])

    const cashInsufficient =
        paymentMethod === 'cash' &&
        Number(cashGiven || 0) < totalAmount

    async function handleCharge() {
        if (processing) return
        const { error } = await processPayment()
        if (error) {
            showToast?.(error, 'error')
            return
        }
        setSuccessModal(true)
    }

    const handleImageError = useCallback((productId) => {
        setFailedImages(prev => ({ ...prev, [productId]: true }))
    }, [])

    return (
        <div className="pos-layout">
            <div className="pos-left">
                <div className="pos-search-bar">
                    <div className="search-wrapper">
                        <Search size={18} className="search-icon" />
                        <input
                            className="search-input"
                            placeholder="Search menu items..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            style={{ paddingLeft: '44px' }}
                        />
                        {search && (
                            <button className="search-clear-btn" onClick={() => setSearch('')} type="button">✕</button>
                        )}
                    </div>
                </div>

                <div className="cat-tabs">
                    <button
                        type="button"
                        className={`cat-tab ${selectedCat === 'all' ? 'active' : ''}`}
                        onClick={() => setSelectedCat('all')}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                        <Layers size={14} /> All
                    </button>
                    {categories.map(c => {
                        const IconComponent = getCategoryIcon(c)
                        return (
                            <button
                                key={c.slug}
                                type="button"
                                className={`cat-tab ${selectedCat === c.slug ? 'active' : ''}`}
                                onClick={() => setSelectedCat(c.slug)}
                                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                            >
                                <IconComponent size={14} />
                                <span>{c.name}</span>
                            </button>
                        )
                    })}
                </div>

                {loading ? (
                    <div className="product-grid"><Skeleton rows={12} /></div>
                ) : filtered.length === 0 ? (
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, padding: 40, color: 'var(--txt3)' }}>
                        <UtensilsCrossed size={40} />
                        <span style={{ fontSize: 18, fontWeight: 500, color: 'var(--txt)' }}>
                            {availableProducts.length === 0 ? 'No products available' : 'No items match your search'}
                        </span>
                        <span style={{ fontSize: 13 }}>
                            {availableProducts.length === 0 ? 'Ask the admin to add products first' : 'Try a different search or category'}
                        </span>
                    </div>
                ) : (
                    <div className="product-grid">
                        {filtered.map(p => {
                            let isOutOfStock = false
                            let isLowStock = false
                            let stockLabel = ''
                            let StockIcon = Package

                            const isFood = p.category_slug === 'food'

                            if (p.inventory_enabled && !isFood) {
                                const minStock = Number(p.minimum_stock || 0)

                                if (p.category_slug === 'drinks') {
                                    const stock = Number(p.current_stock || 0)
                                    isOutOfStock = stock <= 0
                                    isLowStock = !isOutOfStock && stock <= minStock
                                    stockLabel = `Stock: ${stock}`
                                    StockIcon = Package
                                } else if (p.category_slug === 'desserts') {
                                    const weight = Number(p.current_weight || 0)
                                    isOutOfStock = weight <= 0
                                    isLowStock = !isOutOfStock && weight <= minStock
                                    stockLabel = `Wt: ${weight} ${p.stock_unit || 'gram'}`
                                    StockIcon = Scale
                                } else {
                                    const generalStock = Number(p.current_stock ?? p.current_weight ?? 0)
                                    isOutOfStock = generalStock <= 0
                                    isLowStock = !isOutOfStock && generalStock <= minStock
                                    stockLabel = `Stock: ${generalStock}`
                                    StockIcon = Package
                                }
                            }

                            const hasValidImage = p.image_url && !failedImages[p.id]

                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    className="product-tile"
                                    onClick={() => !isOutOfStock && addToCart(p)}
                                    disabled={isOutOfStock}
                                    style={{
                                        opacity: isOutOfStock ? 0.45 : 1,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        padding: '10px',
                                        height: hasValidImage ? '200px' : '135px',
                                        minHeight: hasValidImage ? '200px' : '135px',
                                        transition: 'all 0.15s ease'
                                    }}
                                >
                                    {hasValidImage ? (
                                        <div className="tile-img" style={{ width: '100%', height: '110px', overflow: 'hidden', borderRadius: '6px', marginBottom: '8px' }}>
                                            <img
                                                src={p.image_url}
                                                alt={p.name}
                                                className="tile-photo"
                                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                                onError={() => handleImageError(p.id)}
                                            />
                                        </div>
                                    ) : (
                                        <div className="tile-placeholder" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '26px', marginBottom: '4px' }}>
                                            <UtensilsCrossed size={18} style={{ color: 'var(--gold, #C9A96E)', opacity: 0.6 }} />
                                        </div>
                                    )}

                                    <div className="tile-info" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', width: '100%', flex: 1 }}>
                                        <div className="tile-name-group" style={{ display: 'flex', flexDirection: 'column', gap: '2px', width: '100%', textAlign: 'center' }}>
                                            <span className="tile-name-ar" dir="rtl" style={{ fontSize: '0.98rem', fontWeight: '700', color: 'var(--txt)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} >
                                                {p.name_ar ? p.name_ar : p.name}
                                            </span>
                                            {p.name_ar && (
                                                <span className="tile-name-en" style={{ fontSize: '0.72rem', color: 'var(--txt3)', textTransform: 'capitalize', display: 'block', fontWeight: '400', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} >
                                                    {p.name}
                                                </span>
                                            )}

                                            {p.inventory_enabled && !isFood && (
                                                <div style={{ fontSize: '11px', marginTop: '3px', fontWeight: '600', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <StockIcon size={12} />
                                                        <span>{stockLabel}</span>
                                                    </div>
                                                    {isOutOfStock && (
                                                        <span style={{ color: 'var(--red)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                            <AlertCircle size={12} /> Out Of Stock
                                                        </span>
                                                    )}
                                                    {isLowStock && (
                                                        <span style={{ color: 'var(--amber)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                            <AlertTriangle size={12} /> Low Stock
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="tile-price" style={{ marginTop: 'auto', textAlign: 'center', fontWeight: '700' }}>
                                        AED {fmtNum(p.price)}
                                    </div>
                                </button>
                            )
                        })}
                    </div>
                )}
            </div>

            <div className="cart-panel">
                <div className="cart-header">
                    <span className="cart-title">Current Order</span>
                    <span className="cart-badge">{cartCount}</span>
                </div>

                <div className="cart-items">
                    {cart.length === 0 ? (
                        <div className="cart-empty">
                            <ShoppingCart size={48} />
                            <span>Tap items to add</span>
                        </div>
                    ) : cart.map(item => (
                        <div key={item.id} className="cart-item">
                            <div className="cart-qty-badge">{item.qty}</div>
                            <div className="cart-item-body">
                                <div className="cart-item-name" dir={item.name_ar ? 'rtl' : 'ltr'} style={{ textAlign: item.name_ar ? 'right' : 'left', fontWeight: '600' }} >
                                    {item.name_ar ? item.name_ar : item.name}
                                </div>
                                <div className="cart-item-unit" style={{ fontSize: '0.72rem', color: 'var(--txt3)' }}>
                                    {item.name_ar && (
                                        <span style={{ textTransform: 'capitalize', marginRight: '6px' }}>
                                            {item.name} ·
                                        </span>
                                    )}
                                    AED {fmtNum(item.price)} × {item.qty}
                                </div>
                            </div>
                            <div className="cart-item-sub">AED {fmtNum(item.price * item.qty)}</div>
                            <div className="cart-item-ctrl">
                                <button className="qty-btn" type="button" onClick={() => updateQty(item.id, item.qty + 1)} aria-label="Increase" >+</button>
                                <button className="qty-btn qty-btn-minus" type="button" onClick={() => updateQty(item.id, item.qty - 1)} aria-label="Decrease" >−</button>
                                <button className="remove-btn" type="button" onClick={() => removeFromCart(item.id)} aria-label="Remove" >✕</button>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="cart-footer">
                    <textarea className="notes-input" rows={2} placeholder="Notes, allergies, special requests…" value={orderNotes} onChange={e => setOrderNotes(e.target.value)} />
                    <div className="discount-row">
                        <span className="meta-label">Discount %</span>
                        <input
                            className="mini-input"
                            type="number"
                            value={discountPct}
                            min={0}
                            max={100}
                            onChange={e => {
                                const val = Number(e.target.value) || 0
                                setDiscountPct(Math.min(100, Math.max(0, val)))
                            }}
                        />
                        <span className="meta-label" style={{ marginLeft: 'auto' }}>
                            VAT {vatRate}%
                        </span>
                    </div>

                    <div className="totals">
                        <div className="total-row">
                            <span>Subtotal</span>
                            <span>AED {fmtNum(subtotal)}</span>
                        </div>
                        <div className="total-row">
                            <span>Discount</span>
                            <span className="text-green">− AED {fmtNum(discountAmount)}</span>
                        </div>
                        <div className="total-row">
                            <span>VAT ({vatRate}%)</span>
                            <span>AED {fmtNum(vatAmount)}</span>
                        </div>
                        <div className="total-row total-row-bold">
                            <span>Total</span>
                            <span>AED {fmtNum(totalAmount)}</span>
                        </div>
                    </div>

                    {/* --- طرق الدفع --- */}
                    <div className="pay-method-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                        <button
                            type="button"
                            className={`pay-btn ${paymentMethod === 'cash' ? 'active' : ''}`}
                            onClick={() => setPaymentMethod('cash')}
                        >
                            <Banknote size={15} />
                            <span>CASH</span>
                        </button>

                        <button
                            type="button"
                            className={`pay-btn ${paymentMethod === 'visa' ? 'active' : ''}`}
                            onClick={() => setPaymentMethod('visa')}
                        >
                            <CreditCard size={15} />
                            <span>VISA</span>
                        </button>

                        <button
                            type="button"
                            className={`pay-btn ${paymentMethod === 'unpaid' ? 'active' : ''}`}
                            onClick={() => setPaymentMethod('unpaid')}
                            style={paymentMethod === 'unpaid' ? { borderColor: '#ef4444', color: '#ef4444', background: 'rgba(239, 68, 68, 0.15)' } : {}}
                        >
                            <Clock size={15} />
                            <span>UNPAID</span>
                        </button>
                    </div>

                    {/* --- أزرار نوع الطلب --- */}
                    <div className="pay-method-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', marginTop: '6px' }}>
                        <button
                            type="button"
                            className={`pay-btn ${orderType === 'dine_in' ? 'active' : ''}`}
                            onClick={() => setOrderType('dine_in')}
                            style={{ padding: '6px 2px', fontSize: '11px' }}
                        >
                            <Utensils size={14} />
                            <span>Dine-In</span>
                        </button>
                        <button
                            type="button"
                            className={`pay-btn ${orderType === 'takeaway' ? 'active' : ''}`}
                            onClick={() => setOrderType('takeaway')}
                            style={{ padding: '6px 2px', fontSize: '11px' }}
                        >
                            <ShoppingBag size={14} />
                            <span>Takeaway</span>
                        </button>
                        <button
                            type="button"
                            className={`pay-btn ${orderType === 'delivery' ? 'active' : ''}`}
                            onClick={() => setOrderType('delivery')}
                            style={{ padding: '6px 2px', fontSize: '11px' }}
                        >
                            <Truck size={14} />
                            <span>Delivery</span>
                        </button>
                    </div>

                    {paymentMethod === 'cash' && (
                        <div style={{ marginTop: '8px' }}>
                            <input
                                className="cash-input"
                                type="number"
                                placeholder="Cash received (AED)…"
                                value={cashGiven}
                                onChange={e => setCashGiven(e.target.value)}
                            />
                            {cashInsufficient && (
                                <div style={{ color: '#ef4444', fontSize: '12px', marginTop: '6px' }}>
                                    Cash amount is less than total bill.
                                </div>
                            )}
                            {cashGiven && changeAmount >= 0 && !cashInsufficient && (
                                <div className="change-row">
                                    <span>Change</span>
                                    <span className="text-green" style={{ fontWeight: 700 }}>
                                        AED {fmtNum(changeAmount)}
                                    </span>
                                </div>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        className="charge-btn"
                        onClick={handleCharge}
                        disabled={cart.length === 0 || processing || cashInsufficient}
                        style={{ marginTop: '8px' }}
                    >
                        {processing ? 'Processing…' : `Charge AED ${fmtNum(totalAmount)}`}
                    </button>
                </div>
            </div>

            {successModal && lastOrder && (
                <Modal onClose={() => setSuccessModal(false)}>
                    <div className="success-screen">
                        <div className="success-tick">✓</div>
                        <h3>Order Saved!</h3>
                        <p style={{ marginTop: 4 }}>
                            Order #{receiptNum} completed
                            {lastOrder.payment_method === 'unpaid' && <span style={{ color: '#ef4444', fontWeight: 'bold', display: 'block', marginTop: '4px' }}>[UNPAID / غير مدفوع]</span>}
                        </p>
                        {Number(lastOrder.change_amount) > 0 && (
                            <div className="change-highlight">
                                <div className="change-label">Change to Return</div>
                                <div className="change-amount">AED {fmtNum(lastOrder.change_amount)}</div>
                            </div>
                        )}
                        <div className="modal-actions" style={{ justifyContent: 'center', marginTop: 20 }}>
                            <button type="button" className="btn btn-ghost" onClick={() => { setReceiptModal(true); setSuccessModal(false) }} >
                                <Printer size={16} /> Receipt Options
                            </button>
                            <button type="button" className="btn btn-gold" onClick={() => setSuccessModal(false)}>
                                New Order
                            </button>
                        </div>
                    </div>
                </Modal>
            )}

            {receiptModal && lastOrder && (
                <Modal onClose={() => setReceiptModal(false)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: '320px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div className="modal-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span>Direct Print Selection</span>
                                <span className="badge badge-gold" style={{ fontSize: '11px' }}>
                                    Order #{receiptNum}
                                </span>
                            </div>
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => setReceiptModal(false)}
                            >
                                ✕
                            </button>
                        </div>

                        {/* --- خانات الاختيار (Checkboxes) المباشرة --- */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: 'rgba(255,255,255,0.05)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '14px', fontWeight: '600' }}>
                                <input
                                    type="checkbox"
                                    checked={printCustomer}
                                    onChange={(e) => setPrintCustomer(e.target.checked)}
                                    style={{ width: '18px', height: '18px', accentColor: 'var(--gold, #C9A96E)', cursor: 'pointer' }}
                                />
                                <span>📄 طباعة فاتورة العميل (Customer Receipt)</span>
                            </label>

                            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '14px', fontWeight: '600' }}>
                                <input
                                    type="checkbox"
                                    checked={printKitchen}
                                    onChange={(e) => setPrintKitchen(e.target.checked)}
                                    style={{ width: '18px', height: '18px', accentColor: 'var(--gold, #C9A96E)', cursor: 'pointer' }}
                                />
                                <span>👨‍🍳 طباعة نسخة المطبخ (Kitchen Slip)</span>
                            </label>
                        </div>

                        {/* زر الطباعة المباشر في السيستم */}
                        <button
                            type="button"
                            className="btn btn-gold"
                            onClick={handleSystemPrint}
                            disabled={!printCustomer && !printKitchen}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px', fontSize: '15px', fontWeight: '700', cursor: 'pointer' }}
                        >
                            <Printer size={18} /> Print Now (طباعة مباشرة)
                        </button>

                        {/* --- محتوى الفواتير المخفي للطباعة أو المعاينة --- */}
                        <div style={{ maxHeight: '40vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px', paddingRight: '4px', border: '1px solid #e5e7eb', padding: '10px', borderRadius: '6px' }}>
                            <div ref={receiptRef} className="print-area">
                                {printCustomer && (
                                    <div>
                                        <ReceiptPreview order={lastOrder} settings={settings} />
                                    </div>
                                )}

                                {printCustomer && printKitchen && (
                                    <div className="page-break" style={{ height: '20px' }} />
                                )}

                                {printKitchen && (
                                    <div>
                                        <KitchenReceipt order={lastOrder} />
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    )
}