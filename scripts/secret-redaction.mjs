const pattern = () => /oculyr_claim_v1_[A-Za-z0-9_-]+|oculyr_device_v1_[A-Za-z0-9_-]{43}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g

export function hasSecrets(text, values = []) {
  return values.some(value => value && text.includes(value)) || pattern().test(text)
}
export function redactSecrets(text, values = []) {
  for (const value of values) if (value) text = text.replaceAll(value, '[redacted]')
  return text.replace(pattern(), '[redacted credential]')
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[redacted database URL]')
}
