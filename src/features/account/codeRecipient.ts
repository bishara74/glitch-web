export function westernDigits(text: string) {
  return text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));
}

export function normalizeCodePhone(input: string) {
  const phone = westernDigits(input).replace(/[\s()\p{Bidi_Control}-]/gu, "");
  if (/^05\d{8}$/.test(phone)) {
    // Jawwal and Ooredoo use 059 and 056. Other local 05 numbers use +972.
    const country = /^05[69]/.test(phone) ? "+970" : "+972";
    return country + phone.slice(1);
  }
  return phone
    .replace(/^00/, "+")
    .replace(/^\+?(970|972)0?(5\d{8})$/, "+$1$2")
    .replace(/^\+972(5[69]\d{7})$/, "+970$1");
}

export function normalizeCodeEmail(input: string) {
  return input.trim().toLowerCase();
}
