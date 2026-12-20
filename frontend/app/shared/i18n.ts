import en from './en.json'
export function t(key: keyof typeof en) {
  return en[key]
}
