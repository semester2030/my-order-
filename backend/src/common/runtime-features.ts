import { PlatformFeatures } from './platform-features';

export function servicePaymentEnabled(): boolean {
  if (process.env.SERVICE_PAYMENT_ENABLED === 'false') return false;
  if (process.env.SERVICE_PAYMENT_ENABLED === 'true') return true;
  return PlatformFeatures.servicePaymentEnabled;
}

export function stcBankMobileTransferEnabled(): boolean {
  if (process.env.STC_BANK_MOBILE_TRANSFER_ENABLED === 'false') return false;
  if (process.env.STC_BANK_MOBILE_TRANSFER_ENABLED === 'true') return true;
  return PlatformFeatures.stcBankMobileTransferEnabled;
}

export function autoAcceptDeclaredBankTransfer(): boolean {
  if (process.env.AUTO_ACCEPT_DECLARED_BANK_TRANSFER === 'true') return true;
  if (process.env.AUTO_ACCEPT_DECLARED_BANK_TRANSFER === 'false') return false;
  return PlatformFeatures.autoAcceptDeclaredBankTransfer;
}
