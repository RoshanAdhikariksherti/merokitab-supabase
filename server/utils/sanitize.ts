function escapeHtml(str: string): string {
  const htmlEscapes: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;",
  };
  
  return str.replace(/[&<>"'/]/g, (char) => htmlEscapes[char] || char);
}

function unescapeHtml(str: string): string {
  const htmlUnescapes: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#x27;": "'",
    "&#x2F;": "/",
  };
  
  return str.replace(/&(?:amp|lt|gt|quot|#x27|#x2F);/g, (entity) => htmlUnescapes[entity] || entity);
}

export function sanitizeInput(input: unknown): unknown {
  if (typeof input === "string") {
    return escapeHtml(input.trim());
  }
  
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeInput(item));
  }
  
  if (input && typeof input === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      sanitized[key] = sanitizeInput(value);
    }
    return sanitized;
  }
  
  return input;
}

export function stripHtml(input: string): string {
  return escapeHtml(input);
}

export function sanitizeForDisplay(input: string): string {
  return escapeHtml(input);
}

export { escapeHtml, unescapeHtml };
