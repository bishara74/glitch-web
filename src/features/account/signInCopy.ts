export type BrowserCopy = {
  browserTitle: string;
  browserMenu: string;
  browserChoose: string;
  browserCopy: string;
};

export type SignInCopy = BrowserCopy & {
  welcome: string;
  close: string;
  whatsapp: string;
  google: string;
  firstTime: string;
  phone: string;
  phoneHint: string;
  code: string;
  codeSent: string;
  codeResent: string;
  verify: string;
  resend: string;
  resendCountdown: string;
  changeNumber: string;
  sending: string;
  verifying: string;
  returning: string;
  failed: string;
  signedIn: string;
  phoneInvalid: string;
  codeInvalid: string;
  rateLimited: string;
  verifyLimited: string;
  providerLimited: string;
};
