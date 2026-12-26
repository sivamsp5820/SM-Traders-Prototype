import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import QRCode from 'qrcode';
import { amountInWordsINR, formatINR, toPaise } from '../shared/erpEngine';
import { MODAL_PANEL_TRANSITION, OVERLAY_BACKDROP_TRANSITION } from '../lib/motionTokens';

export interface PrintLineItem {
  name: string;
  description?: string;
  hsn?: string;
  qty: number;
  unit?: string;
  rate: number;
  cgstRate?: number;
  sgstRate?: number;
  igstRate?: number;
  amount: number;
}

export interface PrintCompanyProfile {
  name?: string;
  tagline?: string;
  tamilTagline?: string;
  thirukkural?: string;
  address?: string;
  gstin?: string;
  phone?: string;
  email?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  gpayNumber?: string;
  jurisdiction?: string;
}

export interface PrintDocumentPayload {
  type: 'invoice' | 'dispatch' | 'receipt' | 'book_debit' | 'stock_statement';
  template?: 'gst_tax_invoice' | 'cash_bill' | 'standard';
  autoPrint?: boolean;
  title: string;
  docNumber: string;
  date: string;
  copyLabel?: string;
  partyName?: string;
  partyAddress?: string;
  partyCity?: string;
  partyState?: string;
  partyPincode?: string;
  partyShippingAddress?: string;
  partyGstin?: string;
  partyMobile?: string;
  meta: Array<{ label: string; value: string }>;
  columns: string[];
  rows: Array<Array<string | number>>;
  items?: PrintLineItem[];
  taxSummary?: {
    subtotal: number;
    cgst: number;
    sgst: number;
    igst: number;
    roundOff: number;
    grandTotal: number;
    cgstRate?: number;
    sgstRate?: number;
  };
  invoiceMeta?: {
    placeOfSupply?: string;
    terms?: string;
    dueDate?: string;
    buyerOrderNo?: string;
    dispatchDocNo?: string;
    dispatchedThrough?: string;
    destination?: string;
  };
  company?: PrintCompanyProfile;
  totals?: Array<{ label: string; value: string; bold?: boolean }>;
  notes?: string;
  footerNote?: string;
}

const formatPrintDate = (iso?: string) => {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return iso;
  return `${m[3]}-${m[2]}-${m[1]}`;
};

const DEFAULT_COMPANY: Required<PrintCompanyProfile> = {
  name: 'SM Traders',
  tagline: 'Manufacturer of Asafoetida',
  tamilTagline: 'கூட்டு பெருங்காயம் உற்பத்தியாளர்',
  thirukkural: '“அறனீனும் இன்பமும் ஈனும் திறனறிந்து தீதின்றி வந்த பொருள்”',
  address: '1/218/4, Opp.To Amala Match Works, Kooraikundu, Virudhunagar, Tamil Nadu - 626003, India',
  gstin: '33CLGPS0110L1ZB',
  phone: '94884 19915 · 86670 10858',
  email: 'smtradersvpt@gmail.com',
  bankName: 'Union Bank Of India, Virudhunagar',
  bankAccountName: 'SM TRADERS',
  bankAccountNumber: '561505080000004',
  bankIfsc: 'UBIN0556157',
  gpayNumber: '9488419915',
  jurisdiction: 'Subject to Virudhunagar / Madurai Jurisdiction',
};

function splitRsPs(amount: number): { rs: string; ps: string } {
  const neg = amount < 0;
  const absPaise = Math.abs(toPaise(amount));
  const rs = Math.floor(absPaise / 100);
  const ps = absPaise % 100;
  return {
    rs: `${neg ? '-' : ''}${rs.toLocaleString('en-IN')}`,
    ps: ps === 0 ? '00' : String(ps).padStart(2, '0'),
  };
}

function SmLogoBadge({ accent }: { accent: 'black' | 'maroon' }) {
  const stroke = accent === 'maroon' ? '#8B1E24' : '#1e293b';
  return (
    <div
      className="w-12 h-12 rounded-full border-2 flex flex-col items-center justify-center shrink-0 select-none"
      style={{ borderColor: stroke, color: stroke }}
    >
      <span className="text-[7px] font-bold tracking-wider leading-none">SM</span>
      <span className="text-[11px] font-black leading-tight">★</span>
      <span className="text-[6px] font-bold tracking-tight leading-none">TRADERS</span>
    </div>
  );
}

export function PrintModal({
  doc,
  onClose,
}: {
  doc: PrintDocumentPayload | null;
  onClose: () => void;
}) {
  const [copyLabel, setCopyLabel] = useState('ORIGINAL FOR RECIPIENT');
  const [qrSvg, setQrSvg] = useState<string>('');
  const lastAutoPrintedRef = React.useRef<string>('');

  const company = { ...DEFAULT_COMPANY, ...(doc?.company || {}) };
  const template = doc?.template ?? 'standard';
  const grandTotal = doc?.taxSummary?.grandTotal ?? 0;

  useEffect(() => {
    if (!doc) return;
    setCopyLabel(doc.copyLabel || 'ORIGINAL FOR RECIPIENT');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  useEffect(() => {
    if (!doc || template !== 'cash_bill') {
      setQrSvg('');
      return;
    }
    const upiUri = `upi://pay?pa=${encodeURIComponent(company.gpayNumber + '@okbizaxis')}&pn=${encodeURIComponent(company.bankAccountName)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(doc.docNumber)}`;
    QRCode.toString(upiUri, { type: 'svg', margin: 1, width: 76, color: { dark: '#8B1E24', light: '#FFFFFF' } })
      .then((svg) => setQrSvg(svg))
      .catch(() => setQrSvg(''));
  }, [doc, template, company.gpayNumber, company.bankAccountName, grandTotal]);

  useEffect(() => {
    if (!doc?.autoPrint) return;
    if (template === 'cash_bill' && !qrSvg) return;
    const key = `${doc.docNumber}:${doc.date}`;
    if (lastAutoPrintedRef.current === key) return;
    lastAutoPrintedRef.current = key;
    const timer = window.setTimeout(() => {
      window.print();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [doc, template, qrSvg]);

  const isA5 = template === 'gst_tax_invoice' || template === 'cash_bill';

  return (
    <AnimatePresence>
      {doc && (
        <motion.div
          key="print-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={OVERLAY_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 overflow-y-auto print-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Print Preview ${doc.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={MODAL_PANEL_TRANSITION}
            className={`w-full ${isA5 ? 'max-w-[640px]' : 'max-w-4xl'} bg-white dark:bg-[#121821] rounded-lg border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[94vh] flex flex-col print-sheet`}
          >
            {/* Preview Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-200 dark:border-slate-800 no-print">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Print Preview · {doc.title}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isA5 ? 'A5 Portrait (148 × 210 mm)' : 'A4 Print-Ready Format'} · {doc.docNumber}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {template === 'gst_tax_invoice' && (
                  <select
                    value={copyLabel}
                    onChange={(e) => setCopyLabel(e.target.value)}
                    aria-label="Invoice copy label"
                    className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                  >
                    <option value="ORIGINAL FOR RECIPIENT">ORIGINAL FOR RECIPIENT</option>
                    <option value="DUPLICATE FOR TRANSPORTER">DUPLICATE FOR TRANSPORTER</option>
                    <option value="TRIPLICATE FOR SUPPLIER">TRIPLICATE FOR SUPPLIER</option>
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close print preview"
                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Printable Body */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 bg-white text-slate-900 print-a5-page">
              {template === 'gst_tax_invoice' && doc.taxSummary && doc.items ? (
                /* TEMPLATE A — A5 GST TAX INVOICE (Matches SM Traders GST Reference) */
                <div className="border border-slate-800 text-[10px] leading-tight text-slate-900 flex flex-col min-h-[182mm] justify-between">
                  <div>
                    {/* Section 1: Company Header */}
                    <div className="flex items-end justify-between gap-3 p-2.5 border-b border-slate-800">
                      <div className="flex items-start gap-2.5">
                        <div className="border border-slate-700 p-1">
                          <SmLogoBadge accent="black" />
                        </div>
                        <div>
                          <p className="text-[13px] font-extrabold tracking-tight">{company.name}</p>
                          <p className="text-[9px] text-slate-700 max-w-[270px]">{company.address}</p>
                          <p className="text-[9px] font-semibold mt-0.5 num">GSTIN {company.gstin}</p>
                          <p className="text-[9px] text-slate-700 num">{company.phone.split('·')[0]?.trim()}</p>
                          <p className="text-[9px] text-slate-700">{company.email}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[12px] font-bold tracking-wide">TAX INVOICE</p>
                        <p className="text-[8px] font-semibold text-slate-600 mt-0.5">{copyLabel}</p>
                      </div>
                    </div>

                    {/* Section 2: Invoice Metadata */}
                    <div className="grid grid-cols-2 border-b border-slate-800 text-[9px]">
                      <div className="p-2 border-r border-slate-800 space-y-0.5">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-600">Invoice Number</span>
                          <span className="font-bold num">: {doc.docNumber}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-600">Invoice Date</span>
                          <span className="font-semibold num">: {formatPrintDate(doc.date)}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-600">Terms</span>
                          <span className="font-semibold">: {doc.invoiceMeta?.terms || 'Net 15'}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-600">Due Date</span>
                          <span className="font-semibold num">: {formatPrintDate(doc.invoiceMeta?.dueDate || doc.date)}</span>
                        </div>
                      </div>
                      <div className="p-2 space-y-0.5">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-600">Place Of Supply</span>
                          <span className="font-semibold">: {doc.invoiceMeta?.placeOfSupply || 'Tamil Nadu (33)'}</span>
                        </div>
                        {doc.invoiceMeta?.buyerOrderNo && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-600">Buyer&apos;s Order No</span>
                            <span className="font-semibold num">: {doc.invoiceMeta.buyerOrderNo}</span>
                          </div>
                        )}
                        {doc.invoiceMeta?.dispatchDocNo && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-600">Dispatch Doc No</span>
                            <span className="font-semibold num">: {doc.invoiceMeta.dispatchDocNo}</span>
                          </div>
                        )}
                        {doc.invoiceMeta?.destination && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-600">Destination</span>
                            <span className="font-semibold">: {doc.invoiceMeta.destination}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Section 3: Bill To / Ship To */}
                    <div className="px-2.5 py-1 bg-slate-100 border-b border-slate-800 font-bold text-[9px] flex justify-between">
                      <span>Bill To</span>
                      {doc.partyShippingAddress && doc.partyShippingAddress !== doc.partyAddress && (
                        <span>Ship To</span>
                      )}
                    </div>
                    <div className="p-2.5 border-b border-slate-800 text-[9px] grid grid-cols-12 gap-3">
                      <div className={`${doc.partyShippingAddress && doc.partyShippingAddress !== doc.partyAddress ? 'col-span-6' : 'col-span-12'} space-y-0.5`}>
                        <p className="font-bold text-[10px] uppercase">{doc.partyName || 'Cash Customer'}</p>
                        {doc.partyAddress && <p className="text-slate-700">{doc.partyAddress}</p>}
                        {(doc.partyCity || doc.partyState || doc.partyPincode) && (
                          <p className="text-slate-700">
                            {[doc.partyCity, doc.partyState, doc.partyPincode].filter(Boolean).join(', ')}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 pt-0.5 num">
                          {doc.partyGstin && <span>GSTIN {doc.partyGstin}</span>}
                          {doc.partyMobile && <span>{doc.partyMobile}</span>}
                        </div>
                      </div>
                      {doc.partyShippingAddress && doc.partyShippingAddress !== doc.partyAddress && (
                        <div className="col-span-6 border-l border-slate-300 pl-3 space-y-0.5">
                          <p className="font-bold text-[9px] text-slate-600">Delivery Address</p>
                          <p className="text-slate-800">{doc.partyShippingAddress}</p>
                        </div>
                      )}
                    </div>

                    {/* Section 4: Fixed-Width Product Table */}
                    <table className="w-full border-collapse text-[9px] table-fixed">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-100">
                          <th className="py-1 px-1 text-center border-r border-slate-800 w-[26px]">S.No</th>
                          <th className="py-1 px-1.5 text-left border-r border-slate-800">Item &amp; Description</th>
                          <th className="py-1 px-1 text-center border-r border-slate-800 w-[56px]">HSN/SAC</th>
                          <th className="py-1 px-1 text-right border-r border-slate-800 w-[46px]">Qty</th>
                          <th className="py-1 px-1 text-right border-r border-slate-800 w-[48px]">Rate</th>
                          {doc.taxSummary.igst > 0 ? (
                            <th className="py-1 px-1 text-right border-r border-slate-800 w-[42px] whitespace-nowrap">IGST</th>
                          ) : (
                            <>
                              <th className="py-1 px-1 text-right border-r border-slate-800 w-[38px] whitespace-nowrap">CGST</th>
                              <th className="py-1 px-1 text-right border-r border-slate-800 w-[38px] whitespace-nowrap">SGST</th>
                            </>
                          )}
                          <th className="py-1 px-1.5 text-right w-[62px]">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {doc.items.map((item, idx) => (
                          <tr key={idx} className="border-b border-slate-300 align-top">
                            <td className="py-1.5 px-1 text-center border-r border-slate-800 num">{idx + 1}</td>
                            <td className="py-1.5 px-1.5 border-r border-slate-800 break-words">
                              <div className="font-semibold">{item.name}</div>
                              {item.description && (
                                <div className="text-[8px] text-slate-600">{item.description}</div>
                              )}
                            </td>
                            <td className="py-1.5 px-1 text-center border-r border-slate-800 num">
                              {item.hsn || '13019013'}
                            </td>
                            <td className="py-1.5 px-1 text-right border-r border-slate-800 num">
                              <div>{item.qty.toFixed(2)}</div>
                              <div className="text-[8px] text-slate-600">{item.unit || 'Cover'}</div>
                            </td>
                            <td className="py-1.5 px-1 text-right border-r border-slate-800 num">
                              {item.rate.toFixed(2)}
                            </td>
                            {doc.taxSummary!.igst > 0 ? (
                              <td className="py-1.5 px-1 text-right border-r border-slate-800 num">
                                {(item.igstRate ?? 5).toFixed(1)}%
                              </td>
                            ) : (
                              <>
                                <td className="py-1.5 px-1 text-right border-r border-slate-800 num">
                                  {(item.cgstRate ?? 2.5).toFixed(1)}%
                                </td>
                                <td className="py-1.5 px-1 text-right border-r border-slate-800 num">
                                  {(item.sgstRate ?? 2.5).toFixed(1)}%
                                </td>
                              </>
                            )}
                            <td className="py-1.5 px-1.5 text-right font-semibold num">
                              {item.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Unified Bottom Block (Left: Words + Notes + Account Detail | Right: Totals Box + Signature) */}
                  <div className="grid grid-cols-12 border-t border-slate-800 print-avoid-break">
                    <div className="col-span-7 p-2.5 border-r border-slate-800 flex flex-col justify-between gap-2.5">
                      <div className="space-y-2">
                        <div>
                          <p className="text-[8.5px] text-slate-600 font-semibold">Total In Words</p>
                          <p className="font-bold italic text-[9px] mt-0.5">
                            {amountInWordsINR(doc.taxSummary.grandTotal)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[8.5px] text-slate-600 font-semibold">Notes</p>
                          <p className="text-[8.5px] text-slate-700 mt-0.5">
                            {doc.notes || doc.footerNote || 'Thanking you for Business with us. Support us to grow together.'}
                          </p>
                        </div>
                      </div>

                      <div>
                        <p className="font-bold text-[8.5px] mb-1">Account Detail &amp; UPI QR</p>
                        <div className="flex items-start gap-2">
                          <table className="flex-1 border border-slate-700 border-collapse text-[8px]">
                            <tbody>
                              <tr className="border-b border-slate-400">
                                <td className="px-1.5 py-0.5 border-r border-slate-400 w-[76px]">Account Name</td>
                                <td className="px-1.5 py-0.5 font-semibold">{company.bankAccountName}</td>
                              </tr>
                              <tr className="border-b border-slate-400">
                                <td className="px-1.5 py-0.5 border-r border-slate-400">Account Number</td>
                                <td className="px-1.5 py-0.5 font-semibold num">{company.bankAccountNumber}</td>
                              </tr>
                              <tr className="border-b border-slate-400">
                                <td className="px-1.5 py-0.5 border-r border-slate-400">IFSC Code</td>
                                <td className="px-1.5 py-0.5 font-semibold num">{company.bankIfsc}</td>
                              </tr>
                              <tr className="border-b border-slate-400">
                                <td className="px-1.5 py-0.5 border-r border-slate-400">Bank Name</td>
                                <td className="px-1.5 py-0.5">{company.bankName}</td>
                              </tr>
                              <tr>
                                <td className="px-1.5 py-0.5 border-r border-slate-400">G-pay Number</td>
                                <td className="px-1.5 py-0.5 font-semibold num">{company.gpayNumber}</td>
                              </tr>
                            </tbody>
                          </table>
                          {qrSvg && (
                            <div className="shrink-0 text-center border border-slate-400 p-1 bg-white">
                              <div
                                className="w-[52px] h-[52px] mx-auto [&>svg]:w-full [&>svg]:h-full"
                                dangerouslySetInnerHTML={{ __html: qrSvg }}
                              />
                              <span className="block text-[7px] text-slate-600 mt-0.5">Scan &amp; Pay</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="col-span-5 flex flex-col justify-between">
                      <div className="p-2.5 border-b border-slate-800 space-y-1 text-[9px]">
                        <div className="flex justify-between">
                          <span>Sub Total</span>
                          <span className="num font-semibold">
                            {doc.taxSummary.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        {doc.taxSummary.igst > 0 ? (
                          <div className="flex justify-between">
                            <span>IGST</span>
                            <span className="num">{doc.taxSummary.igst.toFixed(2)}</span>
                          </div>
                        ) : (
                          <>
                            <div className="flex justify-between">
                              <span>CGST{(doc.taxSummary.cgstRate ?? 2.5).toFixed(1)} ({(doc.taxSummary.cgstRate ?? 2.5).toFixed(1)}%)</span>
                              <span className="num">{doc.taxSummary.cgst.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span>SGST{(doc.taxSummary.sgstRate ?? 2.5).toFixed(1)} ({(doc.taxSummary.sgstRate ?? 2.5).toFixed(1)}%)</span>
                              <span className="num">{doc.taxSummary.sgst.toFixed(2)}</span>
                            </div>
                          </>
                        )}
                        {Math.abs(doc.taxSummary.roundOff) > 0.001 && (
                          <div className="flex justify-between">
                            <span>Round Off</span>
                            <span className="num">{doc.taxSummary.roundOff.toFixed(2)}</span>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-slate-400 pt-1 text-[10.5px] font-extrabold">
                          <span>Total</span>
                          <span className="num">{formatINR(doc.taxSummary.grandTotal)}</span>
                        </div>
                      </div>

                      <div className="p-2.5 flex-1 flex flex-col justify-between text-center">
                        <p className="font-bold text-[9.5px]">For {company.name.toUpperCase()}</p>
                        <div className="h-12" />
                        <div>
                          <p className="text-[8px] font-bold tracking-wide">PROPRIETOR</p>
                          <p className="text-[8px] font-semibold border-t border-slate-500 pt-0.5">
                            Authorized Signature
                          </p>
                          <p className="text-[7px] text-slate-600 mt-0.5">{company.jurisdiction}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : template === 'cash_bill' && doc.taxSummary && doc.items ? (
                /* TEMPLATE B — A5 CASH BILL (Matches SM Traders Red/Maroon Cash Bill Pad with Rs | Ps) */
                <div className="border-2 border-[#8B1E24] text-[10px] leading-tight text-[#6E1419] flex flex-col min-h-[182mm] justify-between">
                  <div>
                    {/* Header with Thirukkural + Logo + Company */}
                    <div className="p-2 border-b border-[#8B1E24]">
                      <p className="text-center text-[8px] font-medium mb-1">{company.thirukkural}</p>
                      <div className="flex items-center justify-between gap-2">
                        <SmLogoBadge accent="maroon" />
                        <div className="text-center flex-1">
                          <div className="inline-block border border-[#8B1E24] rounded-md px-3 py-0.5">
                            <span className="text-sm font-black tracking-wider text-[#8B1E24]">
                              {company.name.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[9px] font-bold mt-0.5">{company.tamilTagline}</p>
                          <p className="text-[8px]">{company.address}</p>
                          <p className="text-[8.5px] font-bold num">GSTIN : {company.gstin}</p>
                        </div>
                        <div className="text-right text-[8.5px] font-bold num shrink-0">
                          <p>{company.phone.split('·')[0]?.trim()}</p>
                          <p>{company.phone.split('·')[1]?.trim()}</p>
                        </div>
                      </div>
                    </div>

                    {/* Customer Info & Bill No/Date */}
                    <div className="grid grid-cols-12 border-b border-[#8B1E24]">
                      <div className="col-span-8 p-2 border-r border-[#8B1E24] space-y-0.5">
                        <p className="text-[9px] font-bold">To. M/s</p>
                        <p className="font-bold text-[10.5px] text-slate-900 pl-3">{doc.partyName || 'Cash Customer'}</p>
                        {doc.partyAddress && <p className="text-[9px] text-slate-800 pl-3">{doc.partyAddress}</p>}
                        {doc.partyMobile && <p className="text-[9px] text-slate-800 pl-3 num">{doc.partyMobile}</p>}
                      </div>
                      <div className="col-span-4 p-2 flex flex-col justify-between">
                        <div className="border-b border-[#8B1E24] text-center pb-0.5 font-extrabold text-[10px]">
                          CASH BILL
                        </div>
                        <div className="space-y-1 mt-1.5 text-[9.5px]">
                          <div className="flex justify-between">
                            <span className="font-bold">No.</span>
                            <span className="font-bold text-slate-900 num">{doc.docNumber}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-bold">Date :</span>
                            <span className="font-semibold text-slate-900 num">{formatPrintDate(doc.date)}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Particulars Table with Value (Rs | Ps) */}
                    <table className="w-full border-collapse text-[9.5px] table-fixed">
                      <thead>
                        <tr className="border-b border-[#8B1E24] bg-[#8B1E24]/5">
                          <th className="py-1 px-2 text-center border-r border-[#8B1E24]" rowSpan={2}>Particulars</th>
                          <th className="py-1 px-1 text-center border-r border-[#8B1E24] w-[48px]" rowSpan={2}>
                            Qty<br /><span className="text-[8px]">(PKT)</span>
                          </th>
                          <th className="py-1 px-1 text-center border-r border-[#8B1E24] w-[58px]" rowSpan={2}>
                            Rate<br /><span className="text-[8px]">(Rs)</span>
                          </th>
                          <th className="py-0.5 px-1 text-center border-b border-[#8B1E24] w-[84px]" colSpan={2}>
                            Value
                          </th>
                        </tr>
                        <tr className="border-b border-[#8B1E24] bg-[#8B1E24]/5 text-[8px]">
                          <th className="py-0.5 px-1 text-center border-r border-[#8B1E24] w-[58px]">(Rs)</th>
                          <th className="py-0.5 px-1 text-center w-[26px]">(Ps)</th>
                        </tr>
                      </thead>
                      <tbody className="text-slate-900">
                        {doc.items.map((item, idx) => {
                          const { rs, ps } = splitRsPs(item.amount);
                          return (
                            <tr key={idx} className="border-b border-[#8B1E24]/20">
                              <td className="py-1.5 px-2 border-r border-[#8B1E24] font-medium">
                                {item.name}
                                {item.hsn ? <span className="text-[8px] text-slate-500 ml-1">(HSN {item.hsn})</span> : null}
                              </td>
                              <td className="py-1.5 px-1 text-center border-r border-[#8B1E24] num">{item.qty}</td>
                              <td className="py-1.5 px-1.5 text-right border-r border-[#8B1E24] num">
                                {item.rate.toFixed(2)}
                              </td>
                              <td className="py-1.5 px-1.5 text-right border-r border-[#8B1E24] font-semibold num">{rs}</td>
                              <td className="py-1.5 px-1 text-center font-semibold num">{ps}</td>
                            </tr>
                          );
                        })}
                        {/* Sub Total / Tax / Round Off inside table matching Cash Bill pad */}
                        {(() => {
                          const sub = splitRsPs(doc.taxSummary.subtotal);
                          const cg = splitRsPs(doc.taxSummary.cgst);
                          const sg = splitRsPs(doc.taxSummary.sgst);
                          const ro = splitRsPs(doc.taxSummary.roundOff);
                          return (
                            <>
                              <tr className="border-t border-[#8B1E24]/40">
                                <td className="py-1 px-2 border-r border-[#8B1E24] text-right font-semibold" colSpan={3}>
                                  Sub Total =
                                </td>
                                <td className="py-1 px-1.5 text-right border-r border-[#8B1E24] font-semibold num">{sub.rs}</td>
                                <td className="py-1 px-1 text-center font-semibold num">{sub.ps}</td>
                              </tr>
                              {doc.taxSummary.cgst > 0 && (
                                <tr>
                                  <td className="py-0.5 px-2 border-r border-[#8B1E24] text-right" colSpan={3}>
                                    CGST - {(doc.taxSummary.cgstRate ?? 2.5).toFixed(1)}%
                                  </td>
                                  <td className="py-0.5 px-1.5 text-right border-r border-[#8B1E24] num">{cg.rs}</td>
                                  <td className="py-0.5 px-1 text-center num">{cg.ps}</td>
                                </tr>
                              )}
                              {doc.taxSummary.sgst > 0 && (
                                <tr>
                                  <td className="py-0.5 px-2 border-r border-[#8B1E24] text-right" colSpan={3}>
                                    SGST - {(doc.taxSummary.sgstRate ?? 2.5).toFixed(1)}%
                                  </td>
                                  <td className="py-0.5 px-1.5 text-right border-r border-[#8B1E24] num">{sg.rs}</td>
                                  <td className="py-0.5 px-1 text-center num">{sg.ps}</td>
                                </tr>
                              )}
                              {Math.abs(doc.taxSummary.roundOff) > 0.001 && (
                                <tr>
                                  <td className="py-0.5 px-2 border-r border-[#8B1E24] text-right" colSpan={3}>
                                    Round Off
                                  </td>
                                  <td className="py-0.5 px-1.5 text-right border-r border-[#8B1E24] num">{ro.rs}</td>
                                  <td className="py-0.5 px-1 text-center num">{ro.ps}</td>
                                </tr>
                              )}
                            </>
                          );
                        })()}
                      </tbody>
                    </table>
                  </div>

                  {/* Bottom: Bank + QR + Total | Words + Signature */}
                  <div>
                    <div className="grid grid-cols-12 border-t border-[#8B1E24] print-avoid-break">
                      <div className="col-span-6 p-2 border-r border-[#8B1E24] text-[8.5px] space-y-0.5">
                        <p className="font-bold underline">A/c. Details</p>
                        <p className="num">A/c. No : {company.bankAccountNumber}</p>
                        <p>Bank Name : {company.bankName}</p>
                        <p className="num">IFSC Code : {company.bankIfsc}</p>
                        <p className="num font-bold">G-Pay No : {company.gpayNumber}</p>
                      </div>
                      <div className="col-span-2 p-1.5 border-r border-[#8B1E24] flex items-center justify-center">
                        {qrSvg ? (
                          <div className="w-16 h-16" dangerouslySetInnerHTML={{ __html: qrSvg }} />
                        ) : (
                          <span className="text-[8px] text-center">UPI QR</span>
                        )}
                      </div>
                      {(() => {
                        const tot = splitRsPs(doc.taxSummary.grandTotal);
                        return (
                          <div className="col-span-4 flex items-center justify-between px-2 py-2">
                            <span className="text-[10px] font-bold">Total</span>
                            <div className="flex items-baseline gap-1.5 text-sm font-black text-slate-900 num">
                              <span>₹ {tot.rs}</span>
                              <span className="text-[10px] font-bold text-slate-600">.{tot.ps}</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="grid grid-cols-12 border-t border-[#8B1E24] print-avoid-break">
                      <div className="col-span-8 p-2 border-r border-[#8B1E24] flex items-center">
                        <p className="text-[9px] font-semibold text-slate-900">
                          Rupees : {amountInWordsINR(doc.taxSummary.grandTotal)}
                        </p>
                      </div>
                      <div className="col-span-4 p-2 text-center flex flex-col justify-between">
                        <p className="text-[8.5px] font-bold">For {company.name.toUpperCase()}</p>
                        <div className="h-7" />
                        <p className="text-[8px] font-semibold">Authorised Signatory</p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* STANDARD REPORT / DISPATCH / RECEIPT PRINT FORMAT */
                <div className="space-y-5">
                  <div className="flex items-start justify-between border-b-2 border-teal-800 pb-3">
                    <div>
                      <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{company.name}</h1>
                      <p className="text-[11px] text-slate-600 mt-0.5">{company.address}</p>
                      <p className="text-[11px] text-slate-600 num">
                        GSTIN: {company.gstin} · Phone: {company.phone} · {company.email}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-teal-900">{doc.title}</p>
                      <p className="text-xs text-slate-700 num mt-1">Doc No: {doc.docNumber}</p>
                      <p className="text-xs text-slate-600 num">Date: {doc.date}</p>
                    </div>
                  </div>

                  {(doc.partyName || doc.meta.length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      {doc.partyName && (
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-500">Party Details</p>
                          <p className="text-sm font-bold text-slate-900">{doc.partyName}</p>
                          {doc.partyAddress && <p className="text-slate-700">{doc.partyAddress}</p>}
                          {doc.partyGstin && <p className="num text-slate-700">GSTIN: {doc.partyGstin}</p>}
                        </div>
                      )}
                      {doc.meta.length > 0 && (
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-500">Document Reference</p>
                          <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5">
                            {doc.meta.map((m) => (
                              <React.Fragment key={m.label}>
                                <dt className="text-slate-500">{m.label}</dt>
                                <dd className="font-medium text-slate-900 num">{m.value}</dd>
                              </React.Fragment>
                            ))}
                          </dl>
                        </div>
                      )}
                    </div>
                  )}

                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-slate-300 bg-slate-50">
                        {doc.columns.map((col, idx) => (
                          <th
                            key={col}
                            className={`py-1.5 px-2 font-semibold text-slate-700 ${
                              idx === 0 || idx === 1 ? 'text-left' : 'text-right'
                            }`}
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {doc.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="border-b border-slate-200">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`py-1.5 px-2 ${
                                cIdx === 0 || cIdx === 1
                                  ? 'text-left text-slate-900'
                                  : 'text-right num text-slate-800'
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {doc.totals && doc.totals.length > 0 && (
                    <div className="flex justify-end">
                      <div className="w-72 space-y-1 text-xs border-t border-slate-200 pt-2">
                        {doc.totals.map((t) => (
                          <div
                            key={t.label}
                            className={`flex justify-between ${
                              t.bold ? 'font-bold text-sm text-slate-900 border-t border-slate-300 pt-1' : 'text-slate-700'
                            }`}
                          >
                            <span>{t.label}</span>
                            <span className="num">{t.value}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-4 border-t border-slate-200 flex items-end justify-between text-xs text-slate-500">
                    <div>
                      <p>{doc.footerNote || 'Computer-generated document · SM Traders ERP'}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">{company.jurisdiction}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-slate-700">For {company.name}</p>
                      <p className="mt-6 border-t border-slate-300 pt-1 text-[11px]">Authorised Signatory</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
