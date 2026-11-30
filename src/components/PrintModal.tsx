import React, { useEffect } from 'react';
import { Printer, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatINR } from '../shared/erpEngine';
import { MODAL_PANEL_TRANSITION, OVERLAY_BACKDROP_TRANSITION } from '../lib/motionTokens';

export interface PrintDocumentPayload {
  type: 'invoice' | 'dispatch' | 'receipt' | 'book_debit' | 'stock_statement';
  title: string;
  docNumber: string;
  date: string;
  partyName?: string;
  partyAddress?: string;
  partyGstin?: string;
  meta: Array<{ label: string; value: string }>;
  columns: string[];
  rows: Array<Array<string | number>>;
  totals?: Array<{ label: string; value: string; bold?: boolean }>;
  footerNote?: string;
}

export function PrintModal({
  doc,
  onClose,
}: {
  doc: PrintDocumentPayload | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  return (
    <AnimatePresence>
      {doc && (
        <motion.div
          key="print-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={OVERLAY_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 overflow-y-auto"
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
            className="w-full max-w-4xl bg-white dark:bg-[#121821] rounded-lg border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[92vh] flex flex-col print-sheet"
          >
            <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 no-print">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Print Preview · {doc.title}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">A4 Print-Ready Format · {doc.docNumber}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 rounded-md bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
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

        <div className="p-8 overflow-y-auto flex-1 bg-white text-slate-900 space-y-6">
          {/* Letterhead */}
          <div className="flex items-start justify-between border-b-2 border-teal-800 pb-4">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">SM Traders</h1>
              <p className="text-xs text-slate-600 mt-0.5">
                No. 42, SIDCO Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600098
              </p>
              <p className="text-xs text-slate-600 num">
                GSTIN: 33AABCS4821M1Z5 · Phone: +91 44 2625 4810 · accounts@smtraders.in
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-teal-900">{doc.title}</p>
              <p className="text-xs text-slate-700 num mt-1">Doc No: {doc.docNumber}</p>
              <p className="text-xs text-slate-600 num">Date: {doc.date}</p>
            </div>
          </div>

          {/* Party & Meta */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            {doc.partyName && (
              <div className="space-y-1">
                <p className="font-semibold text-slate-500">Party Details</p>
                <p className="text-sm font-bold text-slate-900">{doc.partyName}</p>
                {doc.partyAddress && <p className="text-slate-700">{doc.partyAddress}</p>}
                {doc.partyGstin && <p className="num text-slate-700">GSTIN: {doc.partyGstin}</p>}
              </div>
            )}
            <div className="space-y-1">
              <p className="font-semibold text-slate-500">Document Reference</p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                {doc.meta.map((m) => (
                  <React.Fragment key={m.label}>
                    <dt className="text-slate-500">{m.label}</dt>
                    <dd className="font-medium text-slate-900 num">{m.value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </div>
          </div>

          {/* Line Items Table */}
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50">
                {doc.columns.map((col, idx) => (
                  <th
                    key={col}
                    className={`py-2 px-2.5 font-semibold text-slate-700 ${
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
                      className={`py-2 px-2.5 ${
                        cIdx === 0 || cIdx === 1 ? 'text-left text-slate-900' : 'text-right num text-slate-800'
                      }`}
                    >
                      {typeof cell === 'number' ? formatINR(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          {/* Summary Totals */}
          {doc.totals && doc.totals.length > 0 && (
            <div className="flex justify-end">
              <dl className="w-72 space-y-1.5 text-xs">
                {doc.totals.map((t) => (
                  <div
                    key={t.label}
                    className={`flex justify-between ${
                      t.bold ? 'pt-2 border-t border-slate-900 text-sm font-bold text-slate-900' : 'text-slate-700'
                    }`}
                  >
                    <dt>{t.label}</dt>
                    <dd className="num">{t.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {/* Footer / Signatory */}
          <div className="pt-8 border-t border-slate-200 flex items-end justify-between text-xs text-slate-600">
            <div className="max-w-md">
              <p className="font-semibold text-slate-800">Notes & Declaration</p>
              <p className="mt-1">
                {doc.footerNote ||
                  'Certified that the particulars given above are true and correct. Goods dispatch and delivery are governed by separate dispatch challan confirmation.'}
              </p>
            </div>
            <div className="text-right">
              <p className="font-semibold text-slate-900">For SM Traders</p>
              <p className="mt-8 pt-1 border-t border-slate-400">Authorized Signatory</p>
            </div>
          </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
