// ============================================================
// src/pages/OrdersPage.jsx
// ============================================================

import { useOrders } from '../context/OrdersContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useSettings } from '../context/SettingsContext.jsx'
import { useProducts } from '../context/ProductsContext.jsx'
import EditOrderModal from '../components/EditOrderModal.jsx'
import Skeleton from '../components/ui/Skeleton.jsx'
import { fmtNum, fmtDateTime } from '../utils/format.js'
import { useState, useRef, useMemo } from 'react'
import Modal from '../components/ui/Modal.jsx'
import Empty from '../components/ui/Empty.jsx'
import ReceiptPreview from '../components/ui/ReceiptPreview.jsx'
import KitchenReceipt from '../components/ui/KitchenReceipt.jsx'
import { ClipboardList, Printer, Search, Pencil, Trash2 } from 'lucide-react'

function getItemName(item) {
  if (!item) return ''
  if (item.products) {
    return item.products.name_ar || item.products.name || item.products.name_en || ''
  }
  return item.product_name_ar || item.name_ar || item.product_name || item.name || item.product_name_en || ''
}

export default function OrdersPage({ showToast }) {
  const { orders, loading, deleteOrder, updateOrderItems, reload } = useOrders()
  const { products } = useProducts()
  const { isAdmin } = useAuth()
  const { settings } = useSettings()

  const [receiptOrder, setReceiptOrder] = useState(null)
  const [editingOrder, setEditingOrder] = useState(null)
  const [deletingOrder, setDeletingOrder] = useState(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [search, setSearch] = useState('')

  // خانات الاختيار للطباعة في الأرشيف
  const [printCustomer, setPrintCustomer] = useState(true)
  const [printKitchen, setPrintKitchen] = useState(true)

  const printContainerRef = useRef(null)
  const receiptNum = receiptOrder?.invoice_number || receiptOrder?.order_number || receiptOrder?.id?.slice(0, 8) || '1'

  // دالة الطباعة المباشرة في الأرشيف
  const handleSystemPrint = () => {
    const printContent = printContainerRef.current;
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
              <title>Receipt-${receiptNum}</title>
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

  async function confirmDeleteOrder() {
    if (!deletingOrder) return
    setIsDeleting(true)
    const { success, error } = await deleteOrder(deletingOrder.id)
    setIsDeleting(false)

    if (success) {
      showToast?.('تم حذف الطلب بنجاح من قاعدة البيانات', 'info')
      setDeletingOrder(null)
    } else {
      showToast?.(error || 'فشل حذف الطلب', 'error')
    }
  }

  async function handlePaymentChange(orderId, newMethod) {
    const targetOrder = orders.find(o => o.id === orderId)
    if (!targetOrder) return

    const currentItems = targetOrder.items || targetOrder.order_items || []
    const subtotal = Number(targetOrder.subtotal || 0)
    const totalAmount = Number(targetOrder.total_amount || 0)
    const vatAmount = Number(targetOrder.vat_amount || 0)
    const discountAmount = Number(targetOrder.discount_amount || 0)

    const extraUpdates = { payment_method: newMethod }

    const result = await updateOrderItems(
      orderId,
      currentItems,
      subtotal,
      totalAmount,
      vatAmount,
      discountAmount,
      extraUpdates
    )

    if (result.error) {
      showToast?.(result.error, 'error')
    } else {
      showToast?.(`تم تحديث طريقة الدفع إلى ${newMethod.toUpperCase()}`, 'success')
      if (typeof reload === 'function') reload()
    }
  }

  const filteredOrders = useMemo(() => {
    if (!orders || !Array.isArray(orders)) return []
    if (!search.trim()) return orders

    const q = search.trim().toLowerCase().replace(/^#?/, '')
    return orders.filter(o => {
      const invNum = String(o.invoice_number || o.order_number || o.id || '').toLowerCase()
      const cashier = String(o.cashier_name || '').toLowerCase()
      const method = String(o.payment_method || '').toLowerCase()
      const itemsList = Array.isArray(o.items) && o.items.length > 0 ? o.items : (o.order_items || [])
      const itemsText = itemsList.map(i => getItemName(i)).join(' ').toLowerCase()

      return invNum.includes(q) || cashier.includes(q) || method.includes(q) || itemsText.includes(q)
    })
  }, [orders, search])

  return (
    <div className="scroll-view">
      <div className="page-header">
        <div>
          <div className="page-title">Order History</div>
          <div className="page-sub">All processed orders — real-time</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span className="badge badge-gold">{filteredOrders.length} orders</span>
        </div>
      </div>

      {/* شريط البحث فقط بدون فلاتر تواريخ */}
      <div style={{ marginBottom: '20px' }}>
        <div className="search-wrapper" style={{ width: '100%', position: 'relative' }}>
          <Search size={18} className="search-icon" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: 'var(--txt3)' }} />
          <input
            className="search-input"
            type="text"
            placeholder="Search orders, cashier, items, payment..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', paddingLeft: '44px', paddingRight: search ? '40px' : '16px' }}
          />
          {search && (
            <button
              className="search-clear-btn"
              onClick={() => setSearch('')}
              type="button"
              style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--txt3)' }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {loading
        ? <Skeleton rows={8} />
        : filteredOrders.length === 0
          ? (
            <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', minHeight: '300px' }}>
              <Empty
                icon={<ClipboardList size={36} strokeWidth={1.4} />}
                text={search ? "No matching orders" : "No orders yet"}
                sub={search ? "Try searching for another term" : "Processed orders will appear here"}
              />
            </div>
          )
          : (
            <div className="card table-card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Items</th>
                    <th>Cashier</th>
                    <th>Payment Method</th>
                    <th>Time</th>
                    <th>Total (AED)</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map(o => {
                    const method = (o.payment_method || 'cash').toLowerCase()
                    const displayInv = (o.invoice_number || o.order_number || o.id?.slice(0, 8) || '0').toString().replace(/^#?/, '')
                    const itemList = Array.isArray(o.items) && o.items.length > 0 ? o.items : (o.order_items || [])
                    return (
                      <tr key={o.id} className={o.status === 'cancelled' ? 'row-cancelled' : ''}>
                        <td>
                          <span className="order-num">
                            INV-{displayInv.padStart(5, '0')}
                          </span>
                        </td>
                        <td className="items-cell" style={{ maxWidth: '280px' }}>
                          {itemList.length > 0 ? (
                            <>
                              {itemList.slice(0, 2).map((i, idx) => {
                                const qty = i.quantity || i.qty || 1
                                const name = getItemName(i) || 'صنف غير مسمى'
                                return (
                                  <span key={idx}>
                                    {idx > 0 && ', '}
                                    {qty}× {name}
                                  </span>
                                )
                              })}
                              {itemList.length > 2 && (
                                <span style={{ color: 'var(--gold, #c5a059)', fontWeight: 'bold' }}>
                                  {` +${itemList.length - 2}`}
                                </span>
                              )}
                            </>
                          ) : (
                            <span style={{ color: 'var(--txt3)', fontSize: '11px' }}>لا توجد عناصر</span>
                          )}
                        </td>
                        <td style={{ fontSize: 12.5 }}>{o.cashier_name || '—'}</td>
                        <td>
                          <select
                            value={method}
                            onChange={(e) => handlePaymentChange(o.id, e.target.value)}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: '700',
                              border: '1px solid currentColor',
                              cursor: 'pointer',
                              outline: 'none',
                              backgroundColor: method === 'cash' ? 'rgba(34, 197, 94, 0.15)' : method === 'unpaid' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(59, 130, 246, 0.15)',
                              color: method === 'cash' ? '#22c55e' : method === 'unpaid' ? '#ef4444' : '#3b82f6',
                            }}
                          >
                            <option value="cash" style={{ background: '#1e1e1e', color: '#fff' }}>CASH</option>
                            <option value="visa" style={{ background: '#1e1e1e', color: '#fff' }}>VISA</option>
                            <option value="unpaid" style={{ background: '#1e1e1e', color: '#fff' }}>UNPAID</option>
                          </select>
                        </td>
                        <td className="time-cell">{fmtDateTime(o.created_at)}</td>
                        <td><strong>AED {fmtNum(o.total_amount || 0)}</strong></td>
                        <td className="action-cell" style={{ display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => setReceiptOrder(o)}
                            title="View receipt"
                            style={{ color: 'var(--gold, #eab308)' }}
                          >
                            <Printer size={14} strokeWidth={2} />
                          </button>

                          {o.status !== 'cancelled' && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => setEditingOrder(o)}
                              title="Edit order items"
                              style={{ color: 'var(--gold, #eab308)' }}
                            >
                              <Pencil size={14} strokeWidth={2} />
                            </button>
                          )}

                          {isAdmin && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => setDeletingOrder(o)}
                              title="Delete Order Permanently"
                              style={{
                                color: '#ef4444',
                                width: '30px',
                                height: '30px',
                                padding: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              <Trash2 size={14} strokeWidth={2} />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
      }

      {/* --- نافذة تأكيد الحذف --- */}
      {deletingOrder && (
        <Modal onClose={() => setDeletingOrder(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '10px 10px 5px', direction: 'rtl' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: '800' }}>حذف الطلب؟</h3>
            <p style={{ color: '#6b7280', fontSize: '13px', margin: '0 0 24px 0' }}>
              هل أنت تأكد أنك تريد حذف الطلب INV-{String(deletingOrder.invoice_number || deletingOrder.order_number || 0).padStart(5, '0')}؟
            </p>
            <div style={{ display: 'flex', gap: '12px', width: '100%', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={confirmDeleteOrder}
                disabled={isDeleting}
                style={{ flex: 1, padding: '9px 16px', borderRadius: '8px', border: '1px solid #fecaca', backgroundColor: '#fef2f2', color: '#dc2626', fontWeight: '700', cursor: 'pointer' }}
              >
                تأكيد الحذف
              </button>
              <button
                type="button"
                onClick={() => setDeletingOrder(null)}
                disabled={isDeleting}
                style={{ flex: 1, padding: '9px 16px', borderRadius: '8px', border: 'none', backgroundColor: 'transparent', color: '#4b5563', cursor: 'pointer' }}
              >
                إلغاء
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* --- نافذة طباعة الأرشيف مع خانات الاختيار --- */}
      {receiptOrder && (
        <Modal onClose={() => setReceiptOrder(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: '320px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="modal-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>Receipt #{receiptNum}</span>
                <span className="badge badge-gold" style={{ fontSize: '11px' }}>
                  Archive Print
                </span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReceiptOrder(null)}>✕</button>
            </div>

            {/* --- خانات الاختيار (Checkboxes) لطباعة الأرشيف --- */}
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

            <button
              className="btn btn-gold"
              onClick={handleSystemPrint}
              disabled={!printCustomer && !printKitchen}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px', fontSize: '15px', fontWeight: '700', cursor: 'pointer' }}
            >
              <Printer size={16} strokeWidth={2} />
              Print Now (طباعة مباشرة)
            </button>

            <div style={{ maxHeight: '40vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px', paddingRight: '4px', border: '1px solid #e5e7eb', padding: '10px', borderRadius: '6px' }}>
              <div ref={printContainerRef} className="print-area">
                {printCustomer && (
                  <div>
                    <ReceiptPreview order={receiptOrder} settings={settings} />
                  </div>
                )}

                {printCustomer && printKitchen && (
                  <div className="page-break" style={{ height: '20px' }} />
                )}

                {printKitchen && (
                  <div>
                    <KitchenReceipt order={receiptOrder} />
                  </div>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          products={products}
          onClose={() => setEditingOrder(null)}
          showToast={showToast}
          onOrderUpdated={() => {
            if (typeof reload === 'function') reload()
          }}
        />
      )}
    </div>
  )
}