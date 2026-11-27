// Compare national and international representations only with an explicit calling code.
// Keep significant leading zeroes (e.g. Italian landlines); never compare arbitrary suffixes
// across different countries.
export function samePhone(held, wanted, callingCode) {
  const digits=value=>String(value??'').replace(/\D/g,'');
  const a=digits(held),b=digits(wanted);
  if(!a||!b)return false;
  if(a===b)return true;
  const code=/^\+?([1-9]\d{0,3})$/.exec(String(callingCode??''))?.[1];
  if(!code)return false;
  const canonical=value=>{
    const text=String(value).trim(),number=digits(text);
    if(text.startsWith('+'))return number;
    if(text.startsWith('00'))return number.slice(2);
    // These calling plans drop the national trunk 0; other plans retain it.
    const local=['33','44','41','49','31'].includes(code)?number.replace(/^0/,''):number;
    return code+local;
  };
  return canonical(held)===canonical(wanted);
}
