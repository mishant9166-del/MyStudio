const SECRET_PATTERNS = [
    // Google / Gemini API keys
    { regex: /AIza[0-9A-Za-z_-]{20,}/g, replace: '[REDACTED_GOOGLE_KEY]' },
    // OpenAI / Anthropic / generic sk- keys
    { regex: /\bsk-[A-Za-z0-9_-]{16,}/g, replace: '[REDACTED_API_KEY]' },
    // GitHub tokens
    { regex: /\bgh[pousr]_[A-Za-z0-9]{20,}/g, replace: '[REDACTED_GH_TOKEN]' },
    // Bearer / JWT tokens
    { regex: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replace: 'Bearer [REDACTED_TOKEN]' },
    { regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, replace: '[REDACTED_JWT]' },
    // Key/value secrets in logs or JSON
    { regex: /("(?:api_?key|gemini_?key|stream_?key|password|secret|token|authorization|cookie|private_?key)"\s*:\s*)"[^"]*"/gi, replace: '$1"[REDACTED]"' },
    { regex: /\b(api_?key|gemini_?key|stream_?key|password|secret|token|authorization)\s*=\s*([^\s&;,]+)/gi, replace: '$1=[REDACTED]' },
    // RTMP stream keys at the end of rtmp://.../live/<key>
    { regex: /(rtmps?:\/\/[^/\s]+\/[^/\s]+\/)([^\s"']+)/gi, replace: '$1[REDACTED_STREAM_KEY]' },
];

function redactText(input) {
    if (input === null || input === undefined) return '';
    let out = String(input);
    for (const { regex, replace } of SECRET_PATTERNS) {
        out = out.replace(regex, replace);
    }
    return out;
}

function redactValue(val, depth = 0) {
    if (depth > 8) return '[TRUNCATED]';
    if (val === null || val === undefined) return val;
    if (typeof val === 'string') return redactText(val);
    if (typeof val === 'number' || typeof val === 'boolean') return val;
    if (Array.isArray(val)) return val.slice(0, 100).map((item) => redactValue(item, depth + 1));
    if (typeof val === 'object') {
        const out = {};
        const sensitiveKey = /^(api_?key|gemini_?key|stream_?key|password|secret|token|authorization|cookie|private_?key|encryptedStreamKey)$/i;
        for (const [k, v] of Object.entries(val)) {
            if (sensitiveKey.test(k)) {
                out[k] = '[REDACTED]';
            } else {
                out[k] = redactValue(v, depth + 1);
            }
        }
        return out;
    }
    return String(val);
}

module.exports = { redactText, redactValue };
