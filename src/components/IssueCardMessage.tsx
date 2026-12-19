import React from 'react';
import { FileWarning, ReceiptText, UserCheck } from 'lucide-react';

export interface AttachedIssueData {
  ringId?: string;
  title?: string;
  summary?: string;
  category?: string;
  targetRole?: 'operator' | 'admin';
  targetLabel?: string;
  urgency?: 'normal' | 'high';
  relatedTxId?: string;
  relatedTxSummary?: string;
  userName?: string;
  accountNumber?: string;
  country?: string;
  createdAt?: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  add_money: 'Add Money',
  cash_in: 'Cash In',
  exchange: 'Exchange',
  withdraw: 'Withdraw',
  recharge: 'Mobile Recharge',
  kyc_account: 'KYC / Account',
  balance_dispute: 'Balance / Dispute',
  general: 'General Support',
};

export function parseIssueCard(rawText: string): AttachedIssueData | null {
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  return null;
}

export default function IssueCardMessage({
  rawText,
  showCustomerMeta = false,
}: {
  rawText: string;
  showCustomerMeta?: boolean;
}) {
  const data = parseIssueCard(rawText);

  if (!data) {
    return (
      <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-100">
        {rawText}
      </div>
    );
  }

  const categoryText = CATEGORY_LABELS[data.category || 'general'] || data.category || 'Support';
  const targetText =
    data.targetLabel || (data.targetRole === 'operator' ? 'Sub-Agent (Operator)' : 'Admin Agent');

  return (
    <div className="w-full max-w-md rounded-2xl bg-slate-900/95 border border-amber-500/30 p-4 shadow-lg text-left space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-400">
        <span className="inline-flex items-center gap-1.5">
          <FileWarning className="w-3.5 h-3.5 shrink-0" />
          সংযুক্ত সমস্যা · {categoryText}
        </span>
        <span className="text-slate-400 font-medium">
          {targetText}
          {data.urgency === 'high' ? ' · জরুরি' : ''}
        </span>
      </div>

      <h4 className="text-sm font-bold text-white leading-snug">
        {data.title || 'সাপোর্ট সহায়তা অনুরোধ'}
      </h4>

      <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
        {data.summary}
      </p>

      {(data.relatedTxSummary || data.relatedTxId) && (
        <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-[11px] text-sky-300">
          <ReceiptText className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate tabular-nums">
            {data.relatedTxSummary || `Order ID: ${data.relatedTxId}`}
          </span>
        </div>
      )}

      {showCustomerMeta && (data.userName || data.accountNumber || data.country) && (
        <div className="pt-1.5 border-t border-white/10 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
          <UserCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          {data.userName && <span className="text-slate-200 font-medium">{data.userName}</span>}
          {data.accountNumber && <span className="tabular-nums">· #{data.accountNumber}</span>}
          {data.country && <span>· {data.country}</span>}
        </div>
      )}
    </div>
  );
}
