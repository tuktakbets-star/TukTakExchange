import React, { useState, useEffect } from 'react';
import { supabaseService } from '../../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { 
  Settings as SettingsIcon, 
  Building2, 
  QrCode, 
  Globe, 
  Percent,
  Save,
  Plus,
  Trash2,
  DollarSign,
  Lock,
  Bot,
  Cpu
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { motion } from 'framer-motion';

export default function AdminSettings() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // New states for admin password change
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [telegramMode, setTelegramMode] = useState<'polling' | 'webhook'>('polling');

  const handleChangePassword = async () => {
    if (!newPassword) {
      toast.error('New password cannot be empty');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    setPasswordLoading(true);
    try {
      const { error } = await supabaseService.updatePassword(newPassword);
      if (error) throw error;
      toast.success('Admin password updated successfully!');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: any) {
      console.error('Password update error:', error);
      toast.error(error.message || 'Failed to update password');
    } finally {
      setPasswordLoading(false);
    }
  };
  const [banks, setBanks] = useState<{
    bangladeshBanks: any[];
    indiaBanks: any[];
    pakistanBanks: any[];
    nepalBanks: any[];
    saudiBanks: any[];
    uaeBanks: any[];
    vietnamBanks: any[];
    kuwaitBanks: any[];
    jordanBanks: any[];
    bruneiBanks: any[];
    azerbaijanBanks: any[];
    moldovaBanks: any[];
    bosniaBanks: any[];
    omanBanks: any[];
    kyrgyzstanBanks: any[];
  }>({
    bangladeshBanks: [],
    indiaBanks: [],
    pakistanBanks: [],
    nepalBanks: [],
    saudiBanks: [],
    uaeBanks: [],
    vietnamBanks: [],
    kuwaitBanks: [],
    jordanBanks: [],
    bruneiBanks: [],
    azerbaijanBanks: [],
    moldovaBanks: [],
    bosniaBanks: [],
    omanBanks: [],
    kyrgyzstanBanks: []
  });
  const [serviceFees, setServiceFees] = useState<{
    exchange: any[];
    withdraw: any[];
    recharge: any[];
  }>({
    exchange: [],
    withdraw: [],
    recharge: []
  });

  const [systemName, setSystemName] = useState('Tuktak Exchange');
  const [supportEmail, setSupportEmail] = useState('support@tuktak.com');
  const [facebookLink, setFacebookLink] = useState('');
  const [telegramLink, setTelegramLink] = useState('');
  const [whatsappLink, setWhatsappLink] = useState('');
  const [groupLink, setGroupLink] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    const unsub = supabaseService.subscribeToCollection('admin_settings', [], (data) => {
      const globalRows = (data || []).filter((s: any) => s.key === 'global_settings');
      globalRows.sort((a: any, b: any) => {
        const ta = Number(a?.updatedAt?.valueOf?.() || new Date(a?.updatedAt || 0).getTime() || 0);
        const tb = Number(b?.updatedAt?.valueOf?.() || new Date(b?.updatedAt || 0).getTime() || 0);
        return tb - ta;
      });
      const globalSettings = globalRows[0];
      if (globalSettings) {
        const mergedVal = globalRows.reduce((acc: any, r: any) => ({ ...(r?.value || {}), ...acc }), {});
        setSettings({ ...globalSettings, value: mergedVal });
        setSystemName(mergedVal.systemName || 'Tuktak Exchange');
        setSupportEmail(mergedVal.supportEmail || 'support@tuktak.com');
        setFacebookLink(mergedVal.facebookLink || '');
        setTelegramLink(mergedVal.telegramLink || '');
        setWhatsappLink(mergedVal.whatsappLink || '');
        setGroupLink(mergedVal.groupLink || '');
        if (mergedVal.serviceFees) {
          setServiceFees(mergedVal.serviceFees);
        }
        setBanks({
          bangladeshBanks: mergedVal.bangladeshBanks || [],
          indiaBanks: mergedVal.indiaBanks || [],
          pakistanBanks: mergedVal.pakistanBanks || [],
          nepalBanks: mergedVal.nepalBanks || [],
          saudiBanks: mergedVal.saudiBanks || [],
          uaeBanks: mergedVal.uaeBanks || [],
          vietnamBanks: mergedVal.vietnamBanks || [],
          kuwaitBanks: mergedVal.kuwaitBanks || [],
          jordanBanks: mergedVal.jordanBanks || [],
          bruneiBanks: mergedVal.bruneiBanks || [],
          azerbaijanBanks: mergedVal.azerbaijanBanks || [],
          moldovaBanks: mergedVal.moldovaBanks || [],
          bosniaBanks: mergedVal.bosniaBanks || [],
          omanBanks: mergedVal.omanBanks || [],
          kyrgyzstanBanks: mergedVal.kyrgyzstanBanks || []
        });
        if (mergedVal.telegramMode) {
          setTelegramMode(mergedVal.telegramMode);
        }
      }
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const addBank = (type: keyof typeof banks) => {
    setBanks(prev => ({
      ...prev,
      [type]: [...prev[type], { bankName: '', accountNumber: '', accountHolder: '', active: false }]
    }));
  };

  const removeBank = (type: keyof typeof banks, index: number) => {
    setBanks(prev => ({
      ...prev,
      [type]: prev[type].filter((_, i) => i !== index)
    }));
  };

  const updateBank = (type: keyof typeof banks, index: number, field: string, value: any) => {
    setBanks(prev => {
      const newBanks = [...prev[type]];
      if (field === 'active' && value === true) {
        newBanks.forEach((b, i) => b.active = i === index);
      } else {
        newBanks[index] = { ...newBanks[index], [field]: value };
      }
      return { ...prev, [type]: newBanks };
    });
  };

  const addFeeTier = (type: 'exchange' | 'withdraw' | 'recharge') => {
    setServiceFees(prev => ({
      ...prev,
      [type]: [...prev[type], { min: 0, max: 0, fee: 0, type: 'fixed', currency: 'USD' }]
    }));
  };

  const removeFeeTier = (type: 'exchange' | 'withdraw' | 'recharge', index: number) => {
    setServiceFees(prev => ({
      ...prev,
      [type]: prev[type].filter((_, i) => i !== index)
    }));
  };

  const updateFeeTier = (type: 'exchange' | 'withdraw' | 'recharge', index: number, field: string, value: any) => {
    setServiceFees(prev => {
      const newTiers = [...prev[type]];
      newTiers[index] = { ...newTiers[index], [field]: value };
      return { ...prev, [type]: newTiers };
    });
  };

  const handleSaveSettings = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    const value = {
      ...(settings?.value || {}),
      systemName: systemName.trim() || 'Tuktak Exchange',
      supportEmail: supportEmail.trim(),
      withdrawalFee: formData.get('withdrawalFee') ?? settings?.value?.withdrawalFee ?? '',
      transferFee: formData.get('transferFee') ?? settings?.value?.transferFee ?? '',
      facebookLink: facebookLink.trim(),
      telegramLink: telegramLink.trim(),
      whatsappLink: whatsappLink.trim(),
      groupLink: groupLink.trim(),
      telegramMode,
      // Keep legacy root fields just in case, but prioritize our new lists
      bankName: formData.get('bankName'),
      accountNumber: formData.get('accountNumber'),
      accountHolder: formData.get('accountHolder'),
      qrCode: formData.get('qrCode'),
      ...banks,
      serviceFees
    };

    setSavingSettings(true);
    try {
      if (settings?.id) {
        const res = await supabaseService.updateDocument('admin_settings', settings.id, {
          key: 'global_settings',
          value,
          updated_at: new Date().toISOString()
        });
        if (!res || res.success === false) {
          throw res?.error || new Error('Failed to save settings');
        }
      } else {
        const createdId = await supabaseService.addDocument('admin_settings', {
          key: 'global_settings',
          value,
          updated_at: new Date().toISOString()
        });
        if (!createdId) {
          throw new Error('Failed to create settings');
        }
      }
      toast.success(t('global_settings_updated'));
    } catch (error: any) {
      toast.error(error?.message || t('settings_update_failed'));
    } finally {
      setSavingSettings(false);
    }
  };

  const renderBankList = (type: keyof typeof banks, title: string, color: string) => (
    <Card className="lg:col-span-2 glass-dark border-white/5 rounded-[2.5rem] p-8">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 bg-${color}-600/10 rounded-xl flex items-center justify-center text-${color}-500`}>
            <Building2 className="w-5 h-5" />
          </div>
          <h3 className="text-xl font-display font-bold">{title}</h3>
        </div>
        <Button 
          type="button"
          onClick={() => addBank(type)}
          variant="outline"
          className="border-white/10 hover:bg-white/5 h-10 px-4 rounded-xl flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Add Account
        </Button>
      </div>
      
      <div className="grid md:grid-cols-2 gap-6">
        {banks[type].length === 0 ? (
          <p className="col-span-2 text-center py-8 text-slate-500 italic">No bank accounts configured.</p>
        ) : (
          banks[type].map((bank, index) => (
            <div key={index} className="p-6 rounded-3xl bg-white/5 border border-white/10 space-y-4 relative group">
              <div className="flex justify-between items-center mb-2">
                <h4 className="font-bold text-slate-400">Account #{index + 1}</h4>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <span className={cn("text-[8px] font-bold uppercase", bank.active ? "text-green-500" : "text-slate-500")}>
                      {bank.active ? 'Active' : 'Inactive'}
                    </span>
                    <Switch 
                      checked={bank.active}
                      onCheckedChange={(checked) => updateBank(type, index, 'active', checked)}
                    />
                  </div>
                  <Button 
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => removeBank(type, index)}
                    className="h-8 w-8 text-red-500 hover:bg-red-500/10 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase">Bank/Wallet Name</Label>
                  <Input 
                    value={bank.bankName}
                    onChange={(e) => updateBank(type, index, 'bankName', e.target.value)}
                    placeholder="Bank Name"
                    className="bg-white/5 border-white/10 h-10"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase">Account Number</Label>
                    <Input 
                      value={bank.accountNumber}
                      onChange={(e) => updateBank(type, index, 'accountNumber', e.target.value)}
                      placeholder="Account #"
                      className="bg-white/5 border-white/10 h-10 font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase">Account Holder</Label>
                    <Input 
                      value={bank.accountHolder}
                      onChange={(e) => updateBank(type, index, 'accountHolder', e.target.value)}
                      placeholder="Holder Name"
                      className="bg-white/5 border-white/10 h-10"
                    />
                  </div>
                </div>
                {![
                  'bangladeshBanks',
                  'indiaBanks',
                  'pakistanBanks',
                  'nepalBanks'
                ].includes(String(type)) && (
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase">QR Code URL (Optional)</Label>
                    <Input 
                      value={bank.qrUrl || ''}
                      onChange={(e) => updateBank(type, index, 'qrUrl', e.target.value)}
                      placeholder="https://..."
                      className="bg-white/5 border-white/10 h-10"
                    />
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );

  const renderFeeTiers = (type: 'exchange' | 'withdraw' | 'recharge', title: string, color: string) => (
    <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 bg-${color}-500/10 rounded-xl flex items-center justify-center text-${color}-500`}>
            <DollarSign className="w-5 h-5" />
          </div>
          <h3 className="text-xl font-display font-bold">{title} Fees</h3>
        </div>
        <Button 
          type="button" 
          onClick={() => addFeeTier(type)}
          variant="outline"
          className="border-white/10 hover:bg-white/5 h-10 px-4 rounded-xl flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Add Tier
        </Button>
      </div>

      <div className="space-y-4">
        {serviceFees[type].length === 0 ? (
          <p className="text-center py-8 text-slate-500 text-sm italic">No fee tiers configured. Transaction will have 0 fee.</p>
        ) : (
          serviceFees[type].map((tier, index) => (
            <div key={index} className="grid grid-cols-5 gap-3 p-4 rounded-2xl bg-white/5 border border-white/10 relative group">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-slate-500">Min (TC)</Label>
                <Input 
                  type="number" 
                  step="any"
                  value={tier.min} 
                  onChange={(e) => updateFeeTier(type, index, 'min', Number(e.target.value))}
                  className="bg-transparent border-white/10 h-10 px-3 rounded-lg text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-slate-500">Max (TC)</Label>
                <Input 
                  type="number" 
                  step="any"
                  value={tier.max} 
                  onChange={(e) => updateFeeTier(type, index, 'max', Number(e.target.value))}
                  className="bg-transparent border-white/10 h-10 px-3 rounded-lg text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-slate-500">Fee (TC / %)</Label>
                <Input 
                  type="number" 
                  step="any"
                  value={tier.fee} 
                  onChange={(e) => updateFeeTier(type, index, 'fee', Number(e.target.value))}
                  className="bg-transparent border-white/10 h-10 px-3 rounded-lg text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-slate-500">Type</Label>
                <select 
                  value={tier.type} 
                  onChange={(e) => updateFeeTier(type, index, 'type', e.target.value)}
                  className="w-full h-10 bg-white/5 border border-white/10 rounded-lg px-2 text-white outline-none text-xs"
                >
                  <option value="fixed">Fixed</option>
                  <option value="percentage">Percentage (%)</option>
                </select>
              </div>
              <div className="flex items-end justify-center">
                <Button 
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => removeFeeTier(type, index)}
                  className="h-10 w-10 text-red-500 hover:bg-red-500/10 rounded-lg"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold">{t('settings')}</h1>
          <p className="text-slate-400 mt-1">{t('realTimeStats')}</p>
        </div>
      </div>

      <form key={settings?.id || 'loading'} onSubmit={handleSaveSettings} className="grid lg:grid-cols-2 gap-8">
        {/* General Settings */}
        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8 h-fit">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-500">
              <Globe className="w-5 h-5" />
            </div>
            <h3 className="text-xl font-display font-bold">{t('about')}</h3>
          </div>
          
          <div className="space-y-6">
            <div className="space-y-2">
              <Label>{t('system_name')}</Label>
              <Input 
                name="systemName" 
                value={systemName}
                onChange={(e) => setSystemName(e.target.value)}
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
            <div className="space-y-2">
              <Label>{t('support_email')}</Label>
              <Input 
                name="supportEmail" 
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
          </div>
        </Card>

        {/* Bank Settings */}
        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8 h-fit">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-red-600/10 rounded-xl flex items-center justify-center text-red-500">
              <Building2 className="w-5 h-5" />
            </div>
            <h3 className="text-xl font-display font-bold">{t('global_bank_info')}</h3>
          </div>
          
          <div className="space-y-6">
            <div className="space-y-2">
              <Label>{t('check_bank')}</Label>
              <select 
                name="bankName" 
                defaultValue={settings?.value?.bankName}
                className="w-full h-12 bg-white/5 border border-white/10 rounded-xl px-4 text-white outline-none focus:ring-2 focus:ring-red-500/20 text-sm"
              >
                <option value="">{t('select_bank')}</option>
                <option value="Vietcombank">Vietcombank</option>
                <option value="Techcombank">Techcombank</option>
                <option value="BIDV">BIDV</option>
                <option value="Agribank">Agribank</option>
                <option value="VPBank">VPBank</option>
                <option value="MB Bank">MB Bank</option>
                <option value="ACB">ACB</option>
                <option value="TPBank">TPBank</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t('account_number')}</Label>
                <Input 
                  name="accountNumber" 
                  defaultValue={settings?.value?.accountNumber} 
                  className="bg-white/5 border-white/10 h-12 rounded-xl" 
                />
              </div>
              <div className="space-y-2">
                <Label>{t('account_holder')}</Label>
                <Input 
                  name="accountHolder" 
                  defaultValue={settings?.value?.accountHolder} 
                  className="bg-white/5 border-white/10 h-12 rounded-xl" 
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-slate-500" />
                {t('qr_code')}
              </Label>
              <Input 
                name="qrCode" 
                defaultValue={settings?.value?.qrCode} 
                placeholder="https://..." 
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
          </div>
        </Card>

        {/* Telegram Integration Settings */}
        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8 h-fit">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-indigo-500/10 rounded-xl flex items-center justify-center text-indigo-400">
              <Bot className="w-5 h-5" />
            </div>
            <h3 className="text-xl font-display font-bold">Telegram Bot Mode</h3>
          </div>

          <div className="space-y-6">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
              <div className="flex flex-col">
                <Label className="text-sm font-bold text-slate-200">Bot Operation Mode</Label>
                <p className="text-xs text-slate-400 mt-1">
                  {telegramMode === 'polling' 
                    ? 'Local background polling is currently active.' 
                    : 'Vercel Serverless Webhook mode is active.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setTelegramMode('polling')}
                  className={cn(
                    "p-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all duration-200",
                    telegramMode === 'polling'
                      ? "bg-indigo-600/20 border-indigo-500/40 text-indigo-300 shadow-lg shadow-indigo-600/5 font-bold"
                      : "bg-transparent border-white/15 text-slate-400 hover:bg-white/5"
                  )}
                >
                  <Cpu className="w-4 h-4" />
                  Polling Mode
                </button>
                <button
                  type="button"
                  onClick={() => setTelegramMode('webhook')}
                  className={cn(
                    "p-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all duration-200",
                    telegramMode === 'webhook'
                      ? "bg-indigo-600/20 border-indigo-500/40 text-indigo-300 shadow-lg shadow-indigo-600/5 font-bold"
                      : "bg-transparent border-white/15 text-slate-400 hover:bg-white/5"
                  )}
                >
                  <Globe className="w-4 h-4" />
                  Webhook Mode (Vercel)
                </button>
              </div>
            </div>

            {telegramMode === 'polling' ? (
              <div className="text-xs text-slate-300 space-y-1 bg-yellow-500/5 border border-yellow-550/25 rounded-2xl p-4">
                <span className="font-bold text-yellow-500 flex items-center gap-1">⚠️ Warning (অবশ্যই পড়ুন):</span>
                <p className="leading-relaxed text-[11px] text-slate-400">
                  Polling Mode-এ থাকলে Telegram প্রতি সেকেন্ডে বট চেক করে। কিন্তু আপনি যখন Vercel-এ Webhook সেট করে রাখেন, তখন Polling Mode অন থাকলে Telegram আপনার Vercel Webhook-টি <b>অটোমেটিক্যালি ডিলেট/বন্ধ</b> করে দেয়। 
                  <br /><br />
                  Vercel deployment সচল রাখতে এখানে <b>Webhook Mode (Vercel)</b> সিলেক্ট করে সেভ করুন।
                </p>
              </div>
            ) : (
              <div className="text-xs text-slate-300 space-y-3 bg-green-500/5 border border-green-500/20 rounded-2xl p-4">
                <span className="font-bold text-green-400 flex items-center gap-1">✅ Webhook Mode Details:</span>
                <p className="leading-relaxed text-[11px] text-slate-400">
                  এই মোড সিলেক্ট করলে লোকাল সার্ভার ব্যাকগ্রাউন্ডে পোলিং স্টপ করে দেয়, ফলে Vercel-এর সাথে কোনো কনফ্লিক্ট বা অটো-অফ হওয়া প্রতিরোধ হয়।
                </p>
                <div className="space-y-1.5">
                  <Label className="text-[10px] text-slate-400 uppercase">Your Webhook URL:</Label>
                  <code className="block bg-black/40 text-sky-400 p-2 rounded text-[10px] select-all break-all border border-white/5">
                    https://tuktakexchange.vercel.app/api/telegram-webhook
                  </code>
                </div>
                <div className="pt-2">
                  <a
                    href="https://tuktakexchange.vercel.app/api/telegram-status?set=true"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center w-full px-3 h-10 bg-indigo-600 hover:bg-indigo-500 text-slate-950 font-extrabold rounded-xl text-[11px] transition-colors shadow-lg shadow-indigo-600/10"
                  >
                    🔗 Click to Automatically Set/Activate Webhook
                  </a>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Stay Connected (Social & Group Links) */}
        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8 h-fit">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400">
              <Globe className="w-5 h-5" />
            </div>
            <h3 className="text-xl font-display font-bold">Stay Connected Links</h3>
          </div>
          
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-xs uppercase text-slate-400">Facebook Page / Link</Label>
              <Input 
                name="facebookLink" 
                value={facebookLink}
                onChange={(e) => setFacebookLink(e.target.value)}
                placeholder="https://facebook.com/yourpage" 
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs uppercase text-slate-400">Telegram Group / Channel / @Username</Label>
              <Input 
                name="telegramLink" 
                value={telegramLink}
                onChange={(e) => setTelegramLink(e.target.value)}
                placeholder="https://t.me/yourchannel অথবা @username" 
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs uppercase text-slate-400">WhatsApp Number / Support / Group Link</Label>
              <Input 
                name="whatsappLink" 
                value={whatsappLink}
                onChange={(e) => setWhatsappLink(e.target.value)}
                placeholder="+8801XXXXXXXXX অথবা https://wa.me/..." 
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs uppercase text-slate-400">Other Group / Website Link</Label>
              <Input 
                name="groupLink" 
                value={groupLink}
                onChange={(e) => setGroupLink(e.target.value)}
                placeholder="https://..." 
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
          </div>
        </Card>

        {/* Change Admin Password */}
        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8 h-fit">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-yellow-500/10 rounded-xl flex items-center justify-center text-yellow-550">
              <Lock className="w-5 h-5 text-yellow-500" />
            </div>
            <h3 className="text-xl font-display font-bold">Change Admin Password</h3>
          </div>
          
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-xs uppercase text-slate-400">New Password</Label>
              <Input 
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs uppercase text-slate-400">Confirm Password</Label>
              <Input 
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm password"
                className="bg-white/5 border-white/10 h-12 rounded-xl" 
              />
            </div>
            <Button 
              type="button"
              onClick={handleChangePassword}
              disabled={passwordLoading}
              className="w-full h-12 bg-yellow-600 hover:bg-yellow-500 text-slate-950 font-black rounded-xl duration-250 mt-4 shadow-xl shadow-yellow-600/10"
            >
              {passwordLoading ? 'Updating Password...' : 'Change Password'}
            </Button>
          </div>
        </Card>

        {/* Dynamic Fee Tiers */}
        <div className="lg:col-span-2 grid md:grid-cols-2 xl:grid-cols-3 gap-8">
          {renderFeeTiers('exchange', 'Exchange', 'purple')}
          {renderFeeTiers('withdraw', 'Withdraw', 'blue')}
          {renderFeeTiers('recharge', 'Recharge', 'yellow')}
        </div>

        <div className="lg:col-span-2 flex justify-end">
          <Button type="submit" disabled={savingSettings} className="h-16 px-12 bg-red-600 hover:bg-red-500 text-white font-bold rounded-2xl shadow-xl shadow-red-600/20 flex items-center gap-3">
            <Save className="w-6 h-6" />
            {savingSettings ? 'Saving...' : t('save')}
          </Button>
        </div>

        {/* Country Bank Settings */}
        {renderBankList('saudiBanks', '🇸🇦 Saudi Arabia Banks / STC Pay / UrPay (SAR Deposit)', 'green')}
        {renderBankList('uaeBanks', '🇦🇪 Dubai (UAE) Banks / Mobile Wallets (AED Deposit)', 'blue')}
        {renderBankList('vietnamBanks', '🇻🇳 Vietnam Banks / MoMo / ZaloPay (VND Deposit)', 'brand-blue')}
        {renderBankList('kuwaitBanks', '🇰🇼 Kuwait Banks / KNET / Wallets (KWD Deposit)', 'green')}
        {renderBankList('jordanBanks', '🇯🇴 Jordan Banks / CliQ / Zain Cash (JOD Deposit)', 'orange')}
        {renderBankList('bruneiBanks', '🇧🇳 Brunei Banks / BIBD / Baiduri (BND Deposit)', 'blue')}
        {renderBankList('azerbaijanBanks', '🇦🇿 Azerbaijan Banks / Kapital / m10 (AZN Deposit)', 'blue')}
        {renderBankList('moldovaBanks', '🇲🇩 Moldova Banks / MAIB / MICB (MDL Deposit)', 'orange')}
        {renderBankList('bosniaBanks', '🇧🇦 Bosnia & Herzegovina Banks (BAM Deposit)', 'blue')}
        {renderBankList('omanBanks', '🇴🇲 Oman Banks / Bank Muscat / Thawani (OMR Deposit)', 'green')}
        {renderBankList('kyrgyzstanBanks', '🇰🇬 Kyrgyzstan Banks / DemirBank / MBank / Optima (KGS Deposit)', 'orange')}
        {renderBankList('bangladeshBanks', '🇧🇩 Bangladesh Bank Details (BDT Cash In)', 'green')}
        {renderBankList('indiaBanks', '🇮🇳 India Bank Details (INR Cash In)', 'orange')}
        {renderBankList('pakistanBanks', '🇵🇰 Pakistan Bank Details (PKR Cash In)', 'green')}
        {renderBankList('nepalBanks', '🇳🇵 Nepal Bank Details (NPR Cash In)', 'blue')}
      </form>
    </div>
  );
}
