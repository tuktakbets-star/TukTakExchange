import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, 
  Building2, 
  User, 
  Landmark, 
  Calendar, 
  DollarSign, 
  Tag, 
  ExternalLink, 
  Image as ImageIcon,
  CheckCircle,
  Clock,
  Eye,
  ShieldCheck,
  Phone,
  Globe,
  Wallet
} from 'lucide-react';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Badge } from './ui/badge';
import { cn } from '@/lib/utils';
import { ImageViewer } from './ImageViewer';
import { formatCurrencyAmount, convertViaUsd } from '../lib/currencyConfig';
import { supabaseService, OperatorExchangePaymentRequest } from '../lib/supabaseService';
import { useUsdRates } from '../hooks/useUsdRates';
import { useTranslation } from 'react-i18next';

interface TransactionDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  tx: any;
  user: any;
}

export const TransactionDetailsModal: React.FC<TransactionDetailsModalProps> = ({
  isOpen,
  onClose,
  tx,
  user
}) => {
  const { t } = useTranslation();
  const { usdRates } = useUsdRates();
  const [viewerSrc, setViewerSrc] = React.useState<string | null>(null);
  const [isViewerOpen, setIsViewerOpen] = React.useState(false);
  const [assignedOperator, setAssignedOperator] = useState<any>(null);
  const [loadingOperator, setLoadingOperator] = useState(false);
  const [adminPayReq, setAdminPayReq] = useState<OperatorExchangePaymentRequest | null>(null);

  const isAdminView = typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');
  const assignedOpId = tx?.assigned_sub_admin_id || tx?.assignedSubAdminId || null;

  useEffect(() => {
    let active = true;
    if (!isOpen || !tx) {
      setAssignedOperator(null);
      setAdminPayReq(null);
      return;
    }

    if (isAdminView) {
      supabaseService.getExchangePaymentRequests().then(({ map }) => {
        if (!active) return;
        setAdminPayReq(map?.[tx.id] || null);
      }).catch(() => {});
    }

    if (!assignedOpId) {
      setAssignedOperator(null);
      setLoadingOperator(false);
      return;
    }

    setLoadingOperator(true);
    supabaseService.getDocument('sub_admins', String(assignedOpId))
      .then(({ data }) => {
        if (!active) return;
        setAssignedOperator(data || null);
      })
      .catch(() => {
        if (!active) return;
        setAssignedOperator(null);
      })
      .finally(() => {
        if (active) setLoadingOperator(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, tx?.id, assignedOpId, isAdminView]);

  if (!tx) return null;

  const opCurr = String(assignedOperator?.balanceType || assignedOperator?.balance_type || 'USD').toUpperCase();
  const opRawBal = Number(assignedOperator?.walletBalance ?? assignedOperator?.wallet_balance ?? assignedOperator?.vndBalance ?? assignedOperator?.vnd_balance ?? 0);
  const opBalanceTc = opCurr === 'USD' || opCurr === 'TC' || opCurr === 'USDT'
    ? opRawBal
    : convertViaUsd(opRawBal, opCurr, 'USD', usdRates);

  const DetailRow = ({ label, value, icon: Icon, isMonospace = false }: any) => (
    <div className="flex justify-between items-start py-3 border-b border-white/5 last:border-0">
      <div className="flex items-center gap-3 text-slate-500">
        {Icon && <Icon className="w-4 h-4 text-slate-500" />}
        <span className="text-xs uppercase tracking-wider font-bold">{label}</span>
      </div>
      <span className={cn(
        "text-sm font-medium text-white text-right break-all max-w-[60%]",
        isMonospace && "font-mono"
      )}>
        {value || 'N/A'}
      </span>
    </div>
  );

  return (
    <>
      <AnimatePresence>
        {isOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-950/80 backdrop-blur-md"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="relative w-full max-w-4xl bg-slate-900 border border-white/10 rounded-[2.5rem] p-8 shadow-2xl overflow-y-auto max-h-[90vh]"
          >
            <div className="flex items-center justify-between mb-8">
              <div>
                <h2 className="text-2xl font-display font-bold text-white">{t('transaction_details')}</h2>
                <p className="text-sm text-slate-500">{t('full_info_id')}: {tx.id}</p>
              </div>
              <button 
                onClick={onClose}
                className="w-10 h-10 bg-white/5 hover:bg-white/10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white transition-all shadow-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid lg:grid-cols-3 gap-8">
              <div className="space-y-6 lg:col-span-1">
                <div>
                  <h3 className="text-sm font-bold text-blue-500 uppercase tracking-widest mb-4">{t('user_info')}</h3>
                  <div className="p-4 rounded-2xl bg-white/5 border border-white/5">
                    <DetailRow label={t('name')} value={user?.displayName} icon={User} />
                    <DetailRow label={t('email')} value={user?.email} icon={User} />
                    <DetailRow label="UID" value={tx.uid} icon={Tag} isMonospace />
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-purple-500 uppercase tracking-widest mb-4">{t('core_transaction')}</h3>
                  <div className="p-4 rounded-2xl bg-white/5 border border-white/5">
                    <DetailRow label={t('type')} value={tx.type} icon={Tag} />
                    <DetailRow label={t('status')} value={tx.status} icon={Tag} />
                    <DetailRow label={t('amount')} value={`${tx.amount?.toLocaleString()} ${tx.currency}`} icon={DollarSign} />
                    {tx.commissionAmount || tx.commission_amount ? (
                      <DetailRow
                        label="Commission"
                        value={`${formatCurrencyAmount(tx.commissionAmount || tx.commission_amount, tx.currency || 'USD')} ${tx.currency || 'USD'}`}
                        icon={Tag}
                      />
                    ) : null}
                    <DetailRow label={t('date')} value={new Date(tx.createdAt || tx.created_at).toLocaleString()} icon={Calendar} />
                  </div>
                </div>

                {isAdminView && (
                  <div>
                    <h3 className="text-sm font-bold text-amber-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" /> Operator Information
                    </h3>
                    <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/20">
                      {!assignedOpId && !adminPayReq ? (
                        <p className="text-xs text-slate-400 italic py-2">
                          এখনো কোনো অপারেটর এই অর্ডার অ্যাক্সেপ্ট/ট্রান্সফার করেনি। (Not assigned yet)
                        </p>
                      ) : loadingOperator ? (
                        <p className="text-xs text-slate-400 py-2">Loading operator info...</p>
                      ) : (
                        <>
                          <DetailRow
                            label="Name"
                            value={assignedOperator?.fullName || assignedOperator?.full_name || adminPayReq?.operatorName || 'Unknown Operator'}
                            icon={User}
                          />
                          <DetailRow
                            label="Username"
                            value={assignedOperator?.username ? `@${assignedOperator.username}` : adminPayReq?.operatorUsername ? `@${adminPayReq.operatorUsername}` : 'N/A'}
                            icon={Tag}
                            isMonospace
                          />
                          {assignedOperator?.phone && (
                            <DetailRow label="Phone" value={assignedOperator.phone} icon={Phone} isMonospace />
                          )}
                          {(assignedOperator?.currentCountry || assignedOperator?.current_country || assignedOperator?.country || adminPayReq?.country) && (
                            <DetailRow
                              label="Country"
                              value={assignedOperator?.currentCountry || assignedOperator?.current_country || assignedOperator?.country || adminPayReq?.country}
                              icon={Globe}
                            />
                          )}
                          {assignedOperator && (
                            <DetailRow
                              label="Balance"
                              value={formatCurrencyAmount(opBalanceTc, 'USD')}
                              icon={Wallet}
                            />
                          )}
                          {(tx.sub_admin_action || tx.subAdminAction) && (
                            <DetailRow
                              label="Action"
                              value={String(tx.sub_admin_action || tx.subAdminAction).replace(/_/g, ' ').toUpperCase()}
                              icon={Clock}
                            />
                          )}
                          {(tx.sub_admin_actioned_at || tx.subAdminActionedAt) && (
                            <DetailRow
                              label="Action Time"
                              value={new Date(tx.sub_admin_actioned_at || tx.subAdminActionedAt).toLocaleString()}
                              icon={Calendar}
                            />
                          )}
                          <DetailRow
                            label="Operator ID"
                            value={String(assignedOpId || adminPayReq?.operatorId || '')}
                            icon={Tag}
                            isMonospace
                          />
                          {adminPayReq && (
                            <div className="mt-3 pt-3 border-t border-amber-500/20 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                  Admin Payment Request
                                </span>
                                <Badge className={cn(
                                  'text-[10px] font-black uppercase',
                                  adminPayReq.status === 'paid'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : adminPayReq.status === 'rejected'
                                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                )}>
                                  {adminPayReq.status === 'requested' ? 'Pending' : adminPayReq.status}
                                </Badge>
                              </div>
                              {adminPayReq.requestedAt && (
                                <p className="text-[11px] text-slate-400">
                                  Requested: {new Date(adminPayReq.requestedAt).toLocaleString()}
                                </p>
                              )}
                              {adminPayReq.note && (
                                <p className="text-[11px] text-amber-200 bg-amber-500/10 rounded-xl px-2.5 py-1.5">
                                  Operator Note: {adminPayReq.note}
                                </p>
                              )}
                              {adminPayReq.adminNote && (
                                <p className="text-[11px] text-emerald-200 bg-emerald-500/10 rounded-xl px-2.5 py-1.5">
                                  Admin Note: {adminPayReq.adminNote}
                                </p>
                              )}
                              {adminPayReq.adminProofUrl && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setViewerSrc(adminPayReq.adminProofUrl || null);
                                    setIsViewerOpen(true);
                                  }}
                                  className="w-full h-9 rounded-xl border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-bold"
                                >
                                  <Eye className="w-3.5 h-3.5 mr-1.5" /> View Admin Payment Proof
                                </Button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-6 lg:col-span-2 grid md:grid-cols-2 gap-6">
                <div className="space-y-6">
                  {(() => {
                    const info = (tx.bankInfo && (tx.bankInfo.bankName || tx.bankInfo.accountNumber || tx.bankInfo.accountName)) ? tx.bankInfo : 
                                 (tx.receiverInfo && (tx.receiverInfo.name || tx.receiverInfo.bankName || tx.receiverInfo.accountNumber)) ? tx.receiverInfo :
                                 (tx.bank_info && (tx.bank_info.bank_name || tx.bank_info.account_number || tx.bank_info.account_name)) ? tx.bank_info :
                                 (tx.receiver_info && (tx.receiver_info.name || tx.receiver_info.bank_name || tx.receiver_info.account_number)) ? tx.receiver_info :
                                 tx;
                    
                    const bankName = info.bankName || info.bank_name || info.method || info.accountType || tx.account_type || tx.accountType;
                    const accountNumber = info.accountNumber || info.account_number || info.number || info.account || info.withdrawal_account_number;
                    const accountName = info.name || info.accountName || info.withdrawal_account_name || info.account_name;
                    const branch = info.branch || info.bank_branch;
                    const qrCode = info.qrCode || info.qr_code || tx.qrCode || tx.qr_code;

                    if (!bankName && !accountNumber && !accountName && !qrCode) return null;

                    return (
                      <div>
                        <h3 className="text-sm font-bold text-green-500 uppercase tracking-widest mb-4">{t('bank_payment_info')}</h3>
                        <div className="p-4 rounded-2xl bg-white/5 border border-white/5">
                          <DetailRow label={t('bank_method')} value={bankName} icon={Landmark} />
                          <DetailRow label={t('account_name')} value={accountName} icon={User} />
                          <DetailRow label={t('account_number')} value={accountNumber} icon={CreditCard} isMonospace />
                          {branch && <DetailRow label={t('branch')} value={branch} icon={Building2} />}
                          {tx.targetAmount && <DetailRow label={t('amount_target')} value={`${tx.targetAmount} ${tx.targetCurrency}`} icon={DollarSign} />}
                          
                          {qrCode && (
                            <div className="mt-4 pt-4 border-t border-white/5 group">
                               <p className="text-[10px] uppercase font-bold text-slate-500 mb-2">{t('qrCode')}</p>
                               <div 
                                 className="relative cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-black/20"
                                 onClick={() => {
                                   setViewerSrc(qrCode);
                                   setIsViewerOpen(true);
                                 }}
                               >
                                 <img src={qrCode} alt="QR Code" referrerPolicy="no-referrer" className="w-full h-auto opacity-80 group-hover:opacity-100 transition-opacity" />
                                 <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/40 backdrop-blur-sm">
                                   <Eye className="w-8 h-8 text-white" />
                                 </div>
                               </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-6">
                  {tx.rechargeDetails && (
                    <div>
                      <h3 className="text-sm font-bold text-yellow-500 uppercase tracking-widest mb-4">{t('recharge_details')}</h3>
                      <div className="p-4 rounded-2xl bg-white/5 border border-white/5">
                        <DetailRow label={t('operator')} value={tx.rechargeDetails.operator} icon={Tag} />
                        <DetailRow label={t('phoneNumber')} value={tx.rechargeDetails.phoneNumber} icon={Tag} />
                        <DetailRow label={t('country')} value={tx.rechargeDetails.country} icon={Tag} />
                      </div>
                    </div>
                  )}

                  {(tx.proofUrl || tx.userProof || tx.proof_url) && (
                    <div>
                      <h3 className="text-sm font-bold text-orange-500 uppercase tracking-widest mb-4">{t('user_payment_proof')}</h3>
                      <div 
                        className="relative cursor-pointer group rounded-2xl overflow-hidden border border-white/10 bg-white/5"
                        onClick={() => {
                          setViewerSrc(tx.proofUrl || tx.userProof || tx.proof_url);
                          setIsViewerOpen(true);
                        }}
                      >
                        <img src={tx.proofUrl || tx.userProof || tx.proof_url} alt="User Proof" referrerPolicy="no-referrer" className="w-full max-h-48 object-cover opacity-60 group-hover:opacity-100 transition-all" />
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/40 backdrop-blur-sm">
                          <Eye className="w-8 h-8 text-white" />
                        </div>
                      </div>
                    </div>
                  )}



                  {(tx.adminProof || tx.admin_proof) && (
                    <div>
                      <h3 className="text-sm font-bold text-blue-500 uppercase tracking-widest mb-4">{t('admin_payout_proof')}</h3>
                      <div 
                        className="relative cursor-pointer group rounded-2xl overflow-hidden border border-white/10 bg-white/5"
                        onClick={() => {
                          setViewerSrc(tx.adminProof || tx.admin_proof);
                          setIsViewerOpen(true);
                        }}
                      >
                        <img src={tx.adminProof || tx.admin_proof} alt="Admin Proof" referrerPolicy="no-referrer" className="w-full max-h-48 object-cover opacity-60 group-hover:opacity-100 transition-all border-2 border-blue-500/20" />
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-blue-600/40 backdrop-blur-sm">
                          <Eye className="w-8 h-8 text-white" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-8 flex justify-end gap-3">
              {tx.status === 'pending' &&
                !window.location.pathname.startsWith('/admin-dashboard') &&
                !window.location.pathname.startsWith('/operator') && (
                <Button 
                  onClick={() => window.location.href = `/waiting/${tx.id}`}
                  className="bg-blue-600 hover:bg-blue-500 text-white border-0 py-6 px-12 rounded-2xl font-bold"
                >
                  {t('view_progress')}
                </Button>
              )}
              <Button onClick={onClose} className="bg-white/5 hover:bg-white/10 text-white border-0 py-6 px-12 rounded-2xl font-bold">
                {t('close_details')}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>

    <ImageViewer 
      isOpen={isViewerOpen}
      onClose={() => setIsViewerOpen(false)}
      src={viewerSrc}
      alt="Transaction Preview"
    />
    </>
  );
};

const CreditCard = Landmark;
