import { forwardRef } from 'react'
import { fmtDateTime, fmtNum } from '../../utils/format.js'

const ReceiptPreview = forwardRef(({ order, settings }, ref) => {
    if (!order) return null

    const s = settings || {}
    const ts = fmtDateTime(order.created_at || order.time)
    const items = Array.isArray(order.items) ? order.items : order.order_items || []

    const pm = (order.payment_method || order.payment || '').toLowerCase()
    const paymentMethodDisplay =
        pm === 'cash' ? 'Cash' :
            pm === 'unpaid' ? 'UNPAID / غير مدفوع' : 'Visa'

    const ot = (order.order_type || 'dine_in').toLowerCase()
    const orderTypeDisplay =
        ot === 'takeaway' ? 'Safar / سفري' :
            ot === 'delivery' ? 'Delivery / توصيل' : 'Dine-In / محلي'

    const subtotal = Number(order.subtotal || 0)
    const discountAmount = Number(order.discount_amount || order.discount || 0)
    const discountPercent =
        discountAmount > 0 && subtotal > 0
            ? ((discountAmount / subtotal) * 100).toFixed(0)
            : 0

    const vatRate = Number(order.vat_rate ?? s.vat_rate ?? 0)
    const taxableAmount = Math.max(0, subtotal - discountAmount)
    const calculatedVat =
        vatRate > 0
            ? Number(order.vat_amount ?? (taxableAmount * (vatRate / 100)))
            : 0

    const totalAmount = Number(
        order.total_amount ||
        order.total ||
        (taxableAmount + calculatedVat)
    )

    const totalItems = items.reduce(
        (sum, item) => sum + Number(item.quantity || item.qty || 0),
        0
    )

    return (
        <div
            ref={ref}
            id="receipt"
            className="receipt"
            style={{
                width: '80mm',
                margin: '0 auto',
                padding: '4mm',
                background: '#fff',
                color: '#000',
                boxSizing: 'border-box',
                fontFamily: "'Outfit', 'Courier New', monospace",
                fontSize: '12px',
                lineHeight: '1.4'
            }}
        >
            <div style={{ textAlign: 'center', marginBottom: '4px' }}>
                <span
                    style={{
                        fontFamily: '"Cinzel","Playfair Display",serif',
                        fontWeight: 800,
                        fontSize: 20,
                        letterSpacing: '2px',
                        display: 'block'
                    }}
                >
                    BAHREE
                </span>
            </div>

            <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '12px' }}>
                {s.name || 'Zahrat Bahary Cafeteria'}
            </div>

            <div style={{ textAlign: 'center', fontSize: '11px' }}>
                {s.address || 'Abu Dhabi, UAE'}
            </div>

            {s.phone && (
                <div style={{ textAlign: 'center', fontSize: '11px' }}>
                    Tel: {s.phone}
                </div>
            )}

            <div style={{ textAlign: 'center', fontSize: '11px' }}>
                TRN: {s.trn || '100234567890003'}
            </div>

            <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Type / النوع:</span>
                <span style={{ fontWeight: 700 }}>{orderTypeDisplay}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Invoice #:</span>
                <span style={{ fontWeight: 700 }}>{order.invoice_number || order.order_number || '1'}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Date:</span>
                <span>{ts}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Cashier:</span>
                <span>{order.cashier_name || order.cashierName || order.user_name || 'Cashier'}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Payment:</span>
                <span style={{ fontWeight: 700, color: pm === 'unpaid' ? '#dc2626' : '#000' }}>{paymentMethodDisplay}</span>
            </div>

            <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

            <div style={{ fontWeight: 700, marginBottom: '6px' }}>ITEMS / الأصناف</div>

            {items.map((item, index) => {
                const qty = Number(item.quantity || item.qty || 1)
                const unitPrice = Number(item.unit_price || item.price || 0)
                const lineTotal = Number(item.line_total || (unitPrice * qty))
                const nameAr = item.product_name_ar || item.name_ar || item.product_name || item.name || ''
                const nameEn = item.product_name_en || item.product_name || item.name || ''

                return (
                    <div key={item.id || index} style={{ marginBottom: '8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <span style={{ fontWeight: 600, flex: 1, paddingRight: '4px' }}>
                                {qty} × {nameAr}
                            </span>
                            <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                                AED {fmtNum(lineTotal)}
                            </span>
                        </div>

                        {nameEn && nameEn !== nameAr && (
                            <div style={{ fontSize: '10px', color: '#444', paddingLeft: '12px' }}>
                                {nameEn}
                            </div>
                        )}

                        <div style={{ fontSize: '10px', color: '#555', paddingLeft: '12px' }}>
                            @ AED {fmtNum(unitPrice)} each
                        </div>
                    </div>
                )
            })}

            <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

            {order.notes && (
                <>
                    <div style={{ marginTop: '4px', marginBottom: '6px', fontSize: '11px', border: '1px dashed #000', padding: '4px 6px', borderRadius: '4px' }}>
                        <span style={{ fontWeight: 'bold', display: 'block' }}>Notes / التعليق:</span>
                        <span>{order.notes}</span>
                    </div>
                    <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
                </>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Total Items / إجمالي القطع:</span>
                <span>{totalItems}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                <span>Subtotal / المجموع:</span>
                <span>AED {fmtNum(subtotal)}</span>
            </div>

            {discountAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                    <span>Discount ({discountPercent}%) / الخصم:</span>
                    <span>- AED {fmtNum(discountAmount)}</span>
                </div>
            )}

            {vatRate > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                    <span>VAT ({vatRate}%) / الضريبة:</span>
                    <span>AED {fmtNum(calculatedVat)}</span>
                </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 900, borderTop: '2px solid #000', paddingTop: '6px', marginTop: '4px' }}>
                <span>TOTAL / الإجمالي:</span>
                <span>AED {fmtNum(totalAmount)}</span>
            </div>

            {pm === 'cash' && (
                <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
                        <span>Cash Received / المدفوع:</span>
                        <span>
                            AED {fmtNum(order.cash_given || order.cashGiven || 0)}
                        </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Change / المتبقي:</span>
                        <span style={{ fontWeight: 700 }}>
                            AED {fmtNum(order.change_amount || order.changeAmount || order.change || 0)}
                        </span>
                    </div>
                </>
            )}

            <div style={{ borderTop: '1px dashed #000', margin: '8px 0' }} />

            <div style={{ textAlign: 'center', marginTop: '10px', fontSize: '10.5px' }}>
                <div style={{ fontWeight: 700, fontSize: '12px' }}>
                    {s.receipt_footer || 'شكراً لزيارتكم'}
                </div>
                <div>Thank you for dining with us</div>
                <div style={{ marginTop: 8, fontSize: '9px', letterSpacing: '1px', textTransform: 'uppercase' }}>
                    Powered by BAHREE.pos
                </div>
            </div>
        </div>
    )
})

ReceiptPreview.displayName = 'ReceiptPreview'

export default ReceiptPreview