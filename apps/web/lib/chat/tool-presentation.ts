export function toolLabel(name: string, t: (key: string) => string, serverTitle?: string) {
  const key = 'tools.names.' + name;
  const translated = t(key);
  if (translated !== key) return translated;
  if (serverTitle?.trim()) return serverTitle.trim();

  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1) || name;
}
